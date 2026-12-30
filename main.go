package main

import (
	"context"
	"embed"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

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
	questCatalogs  questCatalogStore
	diagnostics    atomic.Pointer[TrackingDiagnostics]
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
	firstRun       int64
	folder         string
	logs           string
	autoLogs       bool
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

// Earlier versions did not record first launch. On upgrade the profile
// directory predates settings changes and atomic rewrites of the archive.
func firstRunTime(dir string) int64 {
	path := filepath.Join(dir, "first-run.txt")
	if data, err := os.ReadFile(path); err == nil {
		if at, err := strconv.ParseInt(string(data), 10, 64); err == nil && at > 0 {
			return at
		}
	}
	now := time.Now().UnixMilli()
	if info, err := os.Stat(dir); err == nil {
		if raw, ok := info.Sys().(*syscall.Win32FileAttributeData); ok {
			if at := raw.CreationTime.Nanoseconds() / 1e6; at > 0 && at < now {
				now = at
			}
		}
	}
	if os.MkdirAll(dir, 0700) == nil {
		_ = os.WriteFile(path, []byte(strconv.FormatInt(now, 10)), 0600)
	}
	return now
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	dir, _ := os.UserConfigDir()
	a.config = filepath.Join(dir, "AzimutCustoms", "folder.txt")
	a.firstRun = firstRunTime(filepath.Dir(a.config))
	a.cleanup.Store(readCleanup(a.config))
	a.controls = filepath.Join(dir, "Battlestate Games", "Escape from Tarkov", "Settings", "Control.ini")
	auto, err := os.ReadFile(filepath.Join(dir, "AzimutCustoms", "auto-insert.txt"))
	a.autoInsert.Store(err == nil && string(auto) == "on")
	interval := readInsertInterval(a.config)
	a.insertInterval.Store(&interval)
	a.folder = filepath.Join(documents(), "Escape from Tarkov", "Screenshots")
	a.logs = findLogs()
	a.autoLogs = true
	if s, err := os.ReadFile(filepath.Join(dir, "AzimutCustoms", "logs.txt")); err == nil && filepath.IsAbs(string(s)) {
		a.logs = logsRoot(string(s))
		a.autoLogs = false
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
		path = logsRoot(path)
	}
	if err = os.WriteFile(config, []byte(path), 0600); err != nil {
		return err
	}
	if logs {
		a.logs = path
		a.autoLogs = false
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
	runtime.EventsEmit(a.ctx, "firstRun", a.firstRun)
	a.ocrTarget.Store(nil)
	a.diagnostics.Store(nil)
	a.ocrResults = make(chan OCRResult, 16)
	t := &tracker{ocrResults: a.ocrResults, dir: a.logs, shots: a.folder, store: filepath.Join(filepath.Dir(a.config), "routes-ocr.json"), legacyStore: filepath.Join(filepath.Dir(a.config), "routes.json"), cleanup: a.cleanupMode,
		autoEnabled: a.canAutoInsert, pressInsert: sendGameInsert, interval: a.interval,
		stopOCR: func() { a.ocrTarget.Store(nil) },
		report:  a.diagnostics.Store,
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
	if a.autoLogs {
		t.discoverLogs = findLogs
	}
	go a.watchBindings(ctx)
	go a.watchOCR(ctx)
	go func() { defer close(done); t.run(ctx) }()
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
