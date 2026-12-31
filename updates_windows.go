package main

import (
	"context"
	"crypto/sha256"
	"debug/pe"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"
)

const currentVersion = "1.4.1"
const releasesAPI = "https://api.github.com/repos/Gorefistus/Azimut/releases/latest"
const releaseBase = "https://github.com/Gorefistus/Azimut/releases/download/"
const maxUpdateSize = 128 << 20

var stableTag = regexp.MustCompile(`^v(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$`)

func newer(tag, installed string) bool {
	next, now := stableTag.FindStringSubmatch(tag), stableTag.FindStringSubmatch("v"+installed)
	if next == nil || now == nil {
		return false
	}
	for i := 1; i <= 3; i++ {
		n, _ := strconv.Atoi(next[i])
		c, _ := strconv.Atoi(now[i])
		if n != c {
			return n > c
		}
	}
	return false
}

type releaseFile struct {
	Name   string
	Digest string
	Size   int64
	URL    string `json:"browser_download_url"`
}
type releaseMetadata struct {
	Tag        string `json:"tag_name"`
	Draft      bool
	Prerelease bool
	Assets     []releaseFile
}

var updatesClient = &http.Client{Timeout: 15 * time.Minute, CheckRedirect: func(req *http.Request, via []*http.Request) error {
	if len(via) < 5 && req.URL.Scheme == "https" && req.URL.User == nil {
		switch req.URL.Host {
		case "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com":
			return nil
		}
	}
	return errors.New("unexpected release redirect")
}}

func getUpdateResource(ctx context.Context, client *http.Client, url string) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Azimut/"+currentVersion)
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		return nil, fmt.Errorf("release server HTTP %d", res.StatusCode)
	}
	return res.Body, nil
}

func latestRelease(ctx context.Context, client *http.Client, installed string) (string, releaseFile, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	var empty releaseFile
	body, err := getUpdateResource(ctx, client, releasesAPI)
	if err != nil {
		return "", empty, err
	}
	defer body.Close()
	var r releaseMetadata
	if err = json.NewDecoder(io.LimitReader(body, 1<<20)).Decode(&r); err != nil {
		return "", empty, err
	}
	if r.Draft || r.Prerelease || !newer(r.Tag, installed) {
		return "", empty, nil
	}
	for _, f := range r.Assets {
		if f.Name != "Azimut.exe" {
			continue
		}
		hash, err := hex.DecodeString(strings.TrimPrefix(f.Digest, "sha256:"))
		if f.URL == releaseBase+r.Tag+"/Azimut.exe" && f.Size > 0 && f.Size <= maxUpdateSize && strings.HasPrefix(f.Digest, "sha256:") && err == nil && len(hash) == sha256.Size {
			return r.Tag, f, nil
		}
	}
	return "", empty, errors.New("missing or invalid Windows release asset")
}

// Stage in the same directory so switching files does not cross volumes.
func stageUpdate(ctx context.Context, client *http.Client, asset releaseFile, dir string) (string, error) {
	body, err := getUpdateResource(ctx, client, asset.URL)
	if err != nil {
		return "", err
	}
	defer body.Close()
	out, err := os.CreateTemp(dir, ".azimut-*.tmp")
	if err != nil {
		return "", err
	}
	path := out.Name()
	ok := false
	defer func() {
		if !ok {
			os.Remove(path)
		}
	}()
	sum := sha256.New()
	n, err := io.Copy(io.MultiWriter(out, sum), io.LimitReader(body, asset.Size+1))
	closeErr := out.Close()
	if err != nil || closeErr != nil || n != asset.Size || !strings.EqualFold(asset.Digest, fmt.Sprintf("sha256:%x", sum.Sum(nil))) {
		return "", errors.New("release integrity check failed")
	}
	image, err := pe.Open(path)
	if err != nil {
		return "", err
	}
	image.Close()
	if image.Machine != pe.IMAGE_FILE_MACHINE_AMD64 || image.Characteristics&pe.IMAGE_FILE_DLL != 0 {
		return "", errors.New("wrong executable type")
	}
	ok = true
	return path, nil
}

func replaceUpdate(exe, staged string, launch func(string) error) error {
	backup := exe + ".azimut-previous"
	if err := os.Rename(exe, backup); err != nil {
		return err
	}
	err := os.Rename(staged, exe)
	if err == nil {
		err = launch(exe)
	}
	if err != nil {
		return errors.Join(err, os.Rename(backup, exe))
	}
	return nil
}

func waitForPreviousVersion() {
	if len(os.Args) != 3 || os.Args[1] != "--azimut-restart" {
		return
	}
	pid, err := strconv.ParseUint(os.Args[2], 10, 32)
	if err != nil {
		return
	}
	handle, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err == nil {
		defer windows.CloseHandle(handle)
		windows.WaitForSingleObject(handle, 15000)
	}
}

func (a *App) Version() string { return a.version }
func (a *App) CheckForUpdates() (string, error) {
	tag, _, err := latestRelease(a.ctx, updatesClient, a.version)
	return tag, err
}

func (a *App) InstallUpdate(tag string) error {
	if !a.updating.CompareAndSwap(false, true) {
		return errors.New("busy")
	}
	defer a.updating.Store(false)
	if a.inRaid.Load() || !newer(tag, a.version) {
		return errors.New("unavailable")
	}
	latest, asset, err := latestRelease(a.ctx, updatesClient, a.version)
	if err != nil || tag != latest {
		return errors.New("release changed")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	staged, err := stageUpdate(a.ctx, updatesClient, asset, filepath.Dir(exe))
	if err != nil {
		return err
	}
	defer os.Remove(staged)
	if a.inRaid.Load() || a.ctx.Err() != nil {
		return errors.New("postponed")
	}
	err = replaceUpdate(exe, staged, func(path string) error {
		cmd := exec.Command(path, "--azimut-restart", strconv.Itoa(os.Getpid()))
		if err := cmd.Start(); err != nil {
			return err
		}
		_ = cmd.Process.Release()
		return nil
	})
	if err == nil {
		runtime.Quit(a.ctx)
	}
	return err
}
