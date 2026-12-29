package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// OCR shares the log tracker's lifetime, but never blocks it on image recognition.
type ocrOptions struct{ mode, language string }
type ocrWindow struct{ start, until int64 }

// Keep the single-file updater compatible with installations before 1.3.
//
//go:embed build/ocr/ReadScreen.exe
var readerImage []byte

func installOCRReader(root string) (string, error) {
	dir := filepath.Join(root, "AzimutCustoms", "ocr", fmt.Sprintf("%x", sha256.Sum256(readerImage)))
	path := filepath.Join(dir, "ReadScreen.exe")
	matches := func() bool {
		f, err := os.Open(path)
		if err != nil {
			return false
		}
		defer f.Close()
		data, err := io.ReadAll(io.LimitReader(f, int64(len(readerImage))+1))
		return err == nil && bytes.Equal(data, readerImage)
	}
	if matches() {
		return path, nil
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	tmp, err := os.CreateTemp(dir, "reader-*.tmp")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(readerImage)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return "", err
	}
	if err = os.Rename(tmp.Name(), path); err != nil && !matches() {
		return "", err
	}
	return path, nil
}

func (a *App) observeRaid(key string, value any) {
	switch key {
	case "idle":
		a.ocrTarget.Store(nil)
	case "raid", "raidEnd":
		r, ok := value.(*Raid)
		if !ok || r == nil {
			return
		}
		target := &ocrWindow{start: r.Start}
		if key == "raidEnd" {
			if r.EstimatedEnd || r.End <= 0 {
				a.ocrTarget.Store(nil)
				return
			}
			target.until = r.End + ocrWindowMS
		}
		a.ocrTarget.Store(target)
	}
}

func (a *App) ConfigureOCR(mode, language string) error {
	if mode == "off" {
		a.ocrSettings.Store(nil)
		return nil
	}
	if mode != "visible" && mode != "window" {
		return fmt.Errorf("invalid capture mode")
	}
	if language != "auto" && language != "en-US" && language != "ru-RU" {
		return fmt.Errorf("invalid game language")
	}
	a.ocrSettings.Store(&ocrOptions{mode, language})
	return nil
}

func (a *App) SubmitOCR(result OCRResult) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	target := a.ocrTarget.Load()
	if a.ocrSettings.Load() == nil || target == nil || result.Start != target.start {
		return false
	}
	select {
	case a.ocrResults <- result:
		return true
	default:
		return false
	}
}

func (a *App) ocrLanguage() string {
	data, err := os.ReadFile(filepath.Join(filepath.Dir(a.controls), "Game.ini"))
	var config struct{ Language string }
	if err == nil && json.Unmarshal(data, &config) == nil && strings.HasPrefix(strings.ToLower(config.Language), "ru") {
		return "ru-RU"
	}
	return "en-US"
}

type ocrReader struct {
	cmd    *exec.Cmd
	input  io.WriteCloser
	output *bufio.Scanner
}

func newOCRReader(ctx context.Context, lang, mode string) (*ocrReader, error) {
	root, err := os.UserCacheDir()
	if err != nil {
		return nil, err
	}
	exe, err := installOCRReader(root)
	if err != nil {
		return nil, err
	}
	args := []string{"--live", lang, "--no-preview"}
	if mode == "window" {
		args = append(args, "--wgc")
	}
	cmd := exec.CommandContext(ctx, exe, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	input, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		input.Close()
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		input.Close()
		output.Close()
		return nil, err
	}
	scanner := bufio.NewScanner(output)
	scanner.Buffer(make([]byte, 64*1024), 4<<20)
	return &ocrReader{cmd, input, scanner}, nil
}

func (worker *ocrReader) close() {
	if worker == nil {
		return
	}
	worker.input.Close()
	timer := time.AfterFunc(time.Second, func() { worker.cmd.Process.Kill() })
	worker.cmd.Wait()
	timer.Stop()
}

func (worker *ocrReader) next(results bool) (string, string) {
	timer := time.AfterFunc(12*time.Second, func() { worker.cmd.Process.Kill() })
	defer timer.Stop()
	request := "\n"
	if results {
		request = "results\n"
	}
	if _, err := io.WriteString(worker.input, request); err != nil || !worker.output.Scan() {
		return "error", ""
	}
	var reply struct{ State string }
	if json.Unmarshal(worker.output.Bytes(), &reply) != nil || reply.State == "" {
		return "error", ""
	}
	return reply.State, worker.output.Text()
}

func (a *App) watchOCR(ctx context.Context) {
	var worker *ocrReader
	defer func() { worker.close() }()
	var used *ocrOptions
	var usedRaid int64
	status := ""
	send := func(state string) {
		if ctx.Err() == nil && state != status {
			runtime.EventsEmit(a.ctx, "ocrState", state)
			status = state
		}
	}
	wait := func(d time.Duration) {
		select {
		case <-ctx.Done():
		case <-time.After(d):
		}
	}
	for ctx.Err() == nil {
		settings, target := a.ocrSettings.Load(), a.ocrTarget.Load()
		now := time.Now()
		inactive := target == nil || target.until != 0 && now.UnixMilli() > target.until
		if worker != nil && (settings != used || inactive || target.start != usedRaid) {
			worker.close()
			worker = nil
		}
		if settings == nil || inactive {
			if settings == nil {
				send("off")
			} else {
				send("idle")
			}
			wait(350 * time.Millisecond)
			continue
		}
		if worker == nil {
			language := settings.language
			if language == "auto" {
				language = a.ocrLanguage()
			}
			var err error
			worker, err = newOCRReader(ctx, language, settings.mode)
			if err != nil {
				send("missing")
				wait(2 * time.Second)
				continue
			}
			used, usedRaid = settings, target.start
			send("starting")
		}
		state, payload := worker.next(target.until != 0)
		if ctx.Err() != nil {
			return
		}
		latest := a.ocrTarget.Load()
		if settings != a.ocrSettings.Load() || latest == nil || target.start != latest.start {
			continue
		}
		send(state)
		if state == "live" {
			runtime.EventsEmit(a.ctx, "ocrFrame", target.start, now.UnixMilli(), payload)
		} else if state == "error" {
			worker.close()
			worker = nil
			wait(time.Second)
		}
		wait(650*time.Millisecond - time.Since(now))
	}
}
