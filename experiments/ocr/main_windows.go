package main

import (
	"context"
	"embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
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
	path string
}

var types = map[string]string{".jpg": "jpeg", ".jpeg": "jpeg", ".png": "png", ".webp": "webp"}
var examples = []string{"ex3.webp", "kills3.png", "end2.jpg", "stats2.png", "ex4.png", "ex7.webp", "kills1.jpg"}

func (l *Lab) Open(sample int) (map[string]string, error) {
	var path string
	if sample == -1 {
		var err error
		path, err = runtime.OpenFileDialog(l.ctx, runtime.OpenDialogOptions{Title: "Выбрать скриншот EFT", Filters: []runtime.FileFilter{{DisplayName: "PNG, JPEG, WebP", Pattern: "*.png;*.jpg;*.jpeg;*.webp"}}})
		if err != nil || path == "" {
			return nil, err
		}
	} else if sample >= 0 && sample < len(examples) {
		path = filepath.Join(l.dir, "..", "ocr", examples[sample])
	} else {
		return nil, fmt.Errorf("unknown example")
	}
	kind := types[strings.ToLower(filepath.Ext(path))]
	info, err := os.Stat(path)
	if err != nil {
		return nil, fmt.Errorf("Файл недоступен. Выбери свой скриншот.")
	}
	if kind == "" || !info.Mode().IsRegular() || info.Size() > 32<<20 {
		return nil, fmt.Errorf("Нужен PNG, JPEG или WebP до 32 МБ.")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	l.path = path
	return map[string]string{"name": filepath.Base(path), "image": "data:image/" + kind + ";base64," + base64.StdEncoding.EncodeToString(data)}, nil
}

func (l *Lab) Read(language, mode string) (string, error) {
	if l.path == "" || (language != "en-US" && language != "ru-RU") || (mode != "full" && mode != "panel" && mode != "hud") {
		return "", fmt.Errorf("invalid input")
	}
	ctx, cancel := context.WithTimeout(l.ctx, 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, filepath.Join(l.dir, "ReadScreen.exe"), language, l.path, mode)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	data, err := cmd.Output()
	if failure, ok := err.(*exec.ExitError); ok {
		return "", fmt.Errorf("OCR: %s", strings.TrimSpace(string(failure.Stderr)))
	}
	if err != nil {
		return "", err
	}
	if !json.Valid(data) {
		return "", fmt.Errorf("Ошибка чтения результата OCR")
	}
	return string(data), nil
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
		Title: "Азимут • OCR", Width: 1160, Height: 770, MinWidth: 780, MinHeight: 540,
		BackgroundColour: options.NewRGB(16, 21, 24), Windows: &windows.Options{Theme: windows.Dark},
		AssetServer: &assetserver.Options{Assets: assets}, OnStartup: func(ctx context.Context) { lab.ctx = ctx }, Bind: []interface{}{lab},
	})
	if err != nil {
		panic(err)
	}
}
