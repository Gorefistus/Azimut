package main

import (
	"context"
	"embed"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows/registry"
)

//go:embed all:dist
var assets embed.FS

type App struct {
	ocrSettings    atomic.Pointer[ocrOptions]
	ocrTarget      atomic.Pointer[ocrWindow]
	ocrResults     chan OCRResult
	version        string
	inRaid         atomic.Bool
	updating       atomic.Bool
	ctx            context.Context
	mu             sync.Mutex
	stop           context.CancelFunc
	done           chan struct{}
	config         string
	folder         string
	logs           string
	cleanup        atomic.Value
	controls       string
	autoInsert     atomic.Bool
	insertInterval atomic.Pointer[insertInterval]
	russian        atomic.Bool
}
type Status struct {
	Folder string
	State  string
}

func documents() string {
	key, err := registry.OpenKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders`, registry.QUERY_VALUE)
	if err == nil {
		defer key.Close()
		if val, _, err := key.GetStringValue("Personal"); err == nil {
			if path, err := registry.ExpandString(val); err == nil && path != "" {
				return path
			}
		}
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Documents")
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	dir, _ := os.UserConfigDir()
	a.config = filepath.Join(dir, "AzimutCustoms", "folder.txt")
	a.cleanup.Store(readCleanup(a.config))
	a.controls = filepath.Join(dir, "Battlestate Games", "Escape from Tarkov", "Settings", "Control.ini")
	auto, err := os.ReadFile(filepath.Join(dir, "AzimutCustoms", "auto-insert.txt"))
	a.autoInsert.Store(err == nil && string(auto) == "on")
	interval := readInsertInterval(a.config)
	a.insertInterval.Store(&interval)
	a.folder = filepath.Join(documents(), "Escape from Tarkov", "Screenshots")
	a.logs = findLogs()
	if s, err := os.ReadFile(filepath.Join(dir, "AzimutCustoms", "logs.txt")); err == nil && filepath.IsAbs(string(s)) {
		a.logs = string(s)
	}
	if s, err := os.ReadFile(a.config); err == nil && filepath.IsAbs(string(s)) {
		a.folder = string(s)
	}
}

func (a *App) Parse(name string) (Position, error) { return parsePosition(name) }

const (
	keepShots    = "off"
	recycleShots = "on" // Retain the old boolean preference on upgrades.
	deleteShots  = "delete"
)

func readCleanup(config string) string {
	data, err := os.ReadFile(filepath.Join(filepath.Dir(config), "cleanup.txt"))
	if os.IsNotExist(err) {
		return recycleShots
	}
	if err == nil && (string(data) == recycleShots || string(data) == deleteShots) {
		return string(data)
	}
	return keepShots
}

func (a *App) cleanupMode() string {
	if mode, ok := a.cleanup.Load().(string); ok {
		return mode
	}
	return keepShots
}

func (a *App) SetCleanup(mode string) error {
	if mode != keepShots && mode != recycleShots && mode != deleteShots {
		return fmt.Errorf("unknown screenshot cleanup mode")
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if err := a.writePreference("cleanup.txt", mode); err != nil {
		return err
	}
	a.cleanup.Store(mode)
	return nil
}

func (a *App) SetAutoInsert(enabled bool) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if enabled && !readShotBinding(a.controls).Insert {
		return fmt.Errorf("Insert is not bound to EFT screenshots")
	}
	value := "off"
	if enabled {
		value = "on"
	}
	if err := a.writePreference("auto-insert.txt", value); err != nil {
		return err
	}
	a.autoInsert.Store(enabled)
	return nil
}

func (a *App) writePreference(file, value string) error {
	dir := filepath.Dir(a.config)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, file), []byte(value), 0600)
}

func (a *App) ChooseFolder() error {
	return a.pick(false)
}

func (a *App) ChooseLogs() error { return a.pick(true) }

func (a *App) pick(logs bool) error {
	title := "Папка снимков Escape from Tarkov"
	if logs {
		title = "Папка Logs в каталоге Escape from Tarkov"
	}
	if !a.russian.Load() {
		title = "Escape from Tarkov screenshots folder"
		if logs {
			title = "Logs folder inside the Escape from Tarkov directory"
		}
	}
	path, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: title})
	if err != nil || path == "" {
		return err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if err = os.MkdirAll(filepath.Dir(a.config), 0700); err != nil {
		return err
	}
	config := a.config
	if logs {
		config = filepath.Join(filepath.Dir(config), "logs.txt")
	}
	if err = os.WriteFile(config, []byte(path), 0600); err != nil {
		return err
	}
	if logs {
		a.logs = path
	} else {
		a.folder = path
	}
	a.restart()
	return nil
}

func (a *App) Start() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.restart()
}

func (a *App) restart() {
	if a.stop != nil {
		a.stop()
		<-a.done
	}
	ctx, cancel := context.WithCancel(a.ctx)
	a.stop = cancel
	done := make(chan struct{})
	a.done = done
	runtime.EventsEmit(a.ctx, "cleanup", a.cleanupMode())
	runtime.EventsEmit(a.ctx, "autoInsert", a.autoInsert.Load())
	runtime.EventsEmit(a.ctx, "insertInterval", a.interval())
	a.ocrTarget.Store(nil)
	a.ocrResults = make(chan OCRResult, 16)
	t := &tracker{ocrResults: a.ocrResults, dir: a.logs, shots: a.folder, store: filepath.Join(filepath.Dir(a.config), "routes-ocr.json"), legacyStore: filepath.Join(filepath.Dir(a.config), "routes.json"), cleanup: a.cleanupMode,
		autoEnabled: a.canAutoInsert, pressInsert: sendGameInsert, interval: a.interval,
		stopOCR: func() { a.ocrTarget.Store(nil) },
		emit: func(key string, value any) {
			if ctx.Err() == nil {
				a.observeRaid(key, value)
				switch key {
				case "raid":
					a.inRaid.Store(true)
				case "idle", "raidEnd":
					a.inRaid.Store(false)
				}
				runtime.EventsEmit(a.ctx, key, value)
			}
		}}
	go a.watchBindings(ctx)
	go a.watchOCR(ctx)
	go func() { defer close(done); t.run(ctx) }()
}

// Watch new PNG names only. The tracker handles log parsing and recovery.
func watch(ctx context.Context, dir string, emit func(string, any)) {
	last := ""
	var missingSince time.Time
	for ctx.Err() == nil {
		attempt := time.Now()
		status := func(state string) {
			if state != last {
				emit("status", Status{dir, state})
				last = state
			}
		}
		w, err := fsnotify.NewWatcher()
		if err == nil {
			err = w.Add(dir)
		}
		if err != nil {
			if w != nil {
				w.Close()
			}
			if os.IsNotExist(err) {
				if missingSince.IsZero() {
					missingSince = attempt
				}
				status("missing")
			} else {
				status("error")
			}
		} else {
			// EFT may create both Screenshots and its first PNG between retries.
			// Only recover a new file from that gap, never an old raid on startup.
			recovered := ""
			if !missingSince.IsZero() {
				recovered = recoverFirstShot(dir, missingSince, emit)
				missingSince = time.Time{}
			}
			status("ready")
			consume(ctx, w, dir, recovered, emit)
			w.Close()
			if ctx.Err() != nil {
				return
			}
			status("error")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(2 * time.Second):
		}
	}
}

func recoverFirstShot(dir string, since time.Time, emit func(string, any)) string {
	entries, _ := os.ReadDir(dir)
	var latest string
	var fix Position
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		p, err := parsePosition(entry.Name())
		if err != nil {
			continue
		}
		info, err := entry.Info()
		if err == nil && !info.ModTime().Before(since) {
			latest, fix, since = entry.Name(), p, info.ModTime()
		}
	}
	if latest != "" {
		emit("shot", screenshot{Fix{fix, since.UnixMilli()}, latest})
	}
	return latest
}

func consume(ctx context.Context, w *fsnotify.Watcher, dir string, recovered string, emit func(string, any)) {
	check := time.NewTicker(4 * time.Second)
	defer check.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-w.Errors:
			return
		case <-check.C:
			if _, err := os.Stat(dir); err != nil {
				return
			}
		case event, ok := <-w.Events:
			if !ok {
				return
			}
			if !event.Has(fsnotify.Create) || !strings.EqualFold(filepath.Ext(event.Name), ".png") {
				continue
			}
			if filepath.Base(event.Name) == recovered {
				recovered = ""
				continue
			}
			p, err := parsePosition(event.Name)
			if err != nil {
				emit("invalid", err.Error())
				continue
			}
			at := time.Now()
			if info, err := os.Stat(event.Name); err == nil {
				at = info.ModTime()
			}
			emit("shot", screenshot{Fix{p, at.UnixMilli()}, filepath.Base(event.Name)})
		}
	}
}

func main() {
	waitForPreviousVersion()
	app := &App{version: currentVersion}
	err := wails.Run(&options.App{
		Title: windowTitle(windowsLanguage() == "ru"), Width: 1440, Height: 900, MinWidth: 850, MinHeight: 540,
		WindowStartState: options.Maximised,
		BackgroundColour: options.NewRGB(16, 21, 24),
		Windows:          &windows.Options{Theme: windows.Dark},
		AssetServer:      &assetserver.Options{Assets: assets},
		OnStartup:        app.startup,
		OnShutdown: func(context.Context) {
			app.mu.Lock()
			defer app.mu.Unlock()
			if app.stop != nil {
				app.stop()
				<-app.done
			}
		},
		Bind: []interface{}{app},
	})
	if err != nil {
		log.Fatal(fmt.Errorf("launch: %w", err))
	}
}
