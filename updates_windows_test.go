package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

type testTransport func(req *http.Request) (*http.Response, error)

func (f testTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }
func updateResponse(url string, data []byte) *http.Client {
	return &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() != url || req.Method != "GET" {
			return nil, errors.New("unexpected request")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data))}, nil
	})}
}
func TestUpdateVersion(t *testing.T) {
	for tag, want := range map[string]bool{"v1.10.0": true, "v1.1.1": true, "v1.2.0": true, "v2.0.0": true, "v1.1.0": false, "v1.0.89": false, "v1.2.3-beta": false, "v01.4.4": false, "other": false} {
		if newer(tag, "1.1.0") != want {
			t.Error(tag)
		}
	}
}
func TestReleaseChecks(t *testing.T) {
	ctx := context.Background()
	exe, _ := os.Executable()
	data, err := os.ReadFile(exe)
	if err != nil {
		t.Fatal(err)
	}
	asset := releaseFile{Name: "Azimut.exe", URL: releaseBase + "v3.0.0/Azimut.exe", Size: int64(len(data)), Digest: fmt.Sprintf("sha256:%x", sha256.Sum256(data))}
	meta := releaseMetadata{Tag: "v3.0.0", Assets: []releaseFile{asset}}
	check := func() (string, releaseFile, error) {
		payload, _ := json.Marshal(meta)
		return latestRelease(ctx, updateResponse(releasesAPI, payload), "1.0.0")
	}
	tag, file, err := check()
	if tag != meta.Tag || file != asset || err != nil {
		t.Fatal("valid release", err)
	}
	meta.Prerelease = true
	if tag, _, _ := check(); tag != "" {
		t.Error("prerelease")
	}
	meta.Prerelease = false
	meta.Draft = true
	if tag, _, _ := check(); tag != "" {
		t.Error("draft")
	}
	meta.Draft = false
	meta.Assets[0].URL = "https://example.org/Azimut.exe"
	if _, _, err := check(); err == nil {
		t.Error("foreign source")
	}
	meta.Assets[0] = asset
	meta.Assets[0].Digest = ""
	if _, _, err := check(); err == nil {
		t.Error("missing hash")
	}
	dir := t.TempDir()
	path, err := stageUpdate(ctx, updateResponse(asset.URL, data), asset, dir)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(path); err != nil {
		t.Fatal(err)
	}
	data[len(data)-1] ^= 1
	if _, err = stageUpdate(ctx, updateResponse(asset.URL, data), asset, dir); err == nil {
		t.Error("modified content accepted")
	}
	if _, err = stageUpdate(ctx, updateResponse(asset.URL, data[:5]), asset, dir); err == nil {
		t.Error("truncated file accepted")
	}
	if files, _ := os.ReadDir(dir); len(files) != 0 {
		t.Error("temporary files left behind")
	}
	app := App{version: "1.1.0"}
	app.inRaid.Store(true)
	if app.InstallUpdate("v2.0.0") == nil {
		t.Error("installed during raid")
	}
}
func TestUpdateRollback(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "old.exe")
	temp := filepath.Join(dir, "download")
	if err := os.WriteFile(exe, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(temp, []byte("new"), 0600); err != nil {
		t.Fatal(err)
	}
	if replaceUpdate(exe, temp, func(string) error { return errors.New("launch failed") }) == nil {
		t.Fatal("expected failure")
	}
	if b, _ := os.ReadFile(exe); string(b) != "original" {
		t.Fatal("rollback failed")
	}
}

// Exercise the Windows rename while a disposable copy is still running.
func TestRunningUpdate(t *testing.T) {
	exe, _ := os.Executable()
	if os.Getenv("AZIMUT_TEST_UPDATE_COPY") == "1" && filepath.Base(exe) == "running-test.exe" {
		replacement := filepath.Join(filepath.Dir(exe), "test.tmp")
		data, err := os.ReadFile(exe)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(replacement, data, 0600); err != nil {
			t.Fatal(err)
		}
		if err = replaceUpdate(exe, replacement, func(path string) error {
			return exec.Command(path, "-test.run=^TestUpdateVersion$").Run()
		}); err != nil {
			t.Fatal(err)
		}
		return
	}
	dir := t.TempDir()
	target := filepath.Join(dir, "running-test.exe")
	data, err := os.ReadFile(exe)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(target, data, 0600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(target, "-test.run=^TestRunningUpdate$")
	cmd.Env = append(os.Environ(), "AZIMUT_TEST_UPDATE_COPY=1")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	if _, err := os.Stat(target + ".azimut-previous"); err != nil {
		t.Fatal(err)
	}
}
