package main

import (
	"bufio"
	"context"
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed ui
var ui embed.FS

type Lab struct {
	ctx  context.Context
	dir  string
	mu   sync.Mutex
	stop context.CancelFunc
}

func (l *Lab) Language() string {
	data, err := os.ReadFile(filepath.Join(os.Getenv("APPDATA"), "Battlestate Games", "Escape from Tarkov", "Settings", "Game.ini"))
	var config struct{ Language string }
	if err == nil && json.Unmarshal(data, &config) == nil && config.Language == "ru" {
		return "ru-RU"
	}
	return "en-US"
}

func (l *Lab) Pause() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.stop != nil {
		l.stop()
		l.stop = nil
	}
}

func (l *Lab) Start(lang string, generation int) error {
	if lang != "en-US" && lang != "ru-RU" {
		return fmt.Errorf("invalid language")
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.stop != nil {
		l.stop()
	}
	ctx, cancel := context.WithCancel(l.ctx)
	l.stop = cancel
	cmd := exec.CommandContext(ctx, filepath.Join(l.dir, "ReadScreen.exe"), "--live", lang)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	input, err := cmd.StdinPipe()
	if err != nil {
		cancel()
		return err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		cancel()
		return err
	}
	if err = cmd.Start(); err != nil {
		cancel()
		return err
	}
	go func() {
		defer cancel()
		defer input.Close()
		scanner := bufio.NewScanner(output)
		scanner.Buffer(make([]byte, 128*1024), 4<<20)
		for ctx.Err() == nil {
			start := time.Now()
			if _, err := input.Write([]byte("\n")); err != nil {
				break
			}
			if !scanner.Scan() {
				break
			}
			var state struct{ State string }
			if json.Unmarshal(scanner.Bytes(), &state) != nil {
				break
			}
			runtime.EventsEmit(l.ctx, "ocr:frame", generation, scanner.Text(), time.Since(start).Milliseconds())
			interval := 1500 * time.Millisecond
			if state.State == "live" {
				interval = 650 * time.Millisecond
			}
			select {
			case <-ctx.Done():
			case <-time.After(interval - time.Since(start)):
			}
		}
		input.Close()
		if ctx.Err() == nil {
			runtime.EventsEmit(l.ctx, "ocr:frame", generation, `{"state":"error","error":"Процесс OCR завершился. Перезапусти захват."}`, 0)
		}
		cancel()
		cmd.Wait()
	}()
	return nil
}

func main() {
	exe, err := os.Executable()
	if err != nil {
		panic(err)
	}
	lab := &Lab{dir: filepath.Dir(exe)}
	assets, err := fs.Sub(ui, "ui")
	if err != nil {
		panic(err)
	}
	err = wails.Run(&options.App{
		Title: "Азимут • Live OCR", Width: 1160, Height: 770, MinWidth: 780, MinHeight: 540,
		BackgroundColour: options.NewRGB(16, 21, 24), Windows: &windows.Options{Theme: windows.Dark},
		AssetServer: &assetserver.Options{Assets: assets}, OnStartup: func(ctx context.Context) { lab.ctx = ctx }, Bind: []interface{}{lab},
		OnShutdown: func(context.Context) { lab.Pause() },
	})
	if err != nil {
		panic(err)
	}
}
