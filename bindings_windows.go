package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// Control.ini is JSON. Only the screenshot action leaves the native process.
type shotBinding struct {
	Known       bool
	Keys        []string
	Preferred   string
	PrintScreen bool
	Insert      bool
}

func parseShotBinding(data []byte) shotBinding {
	var controls struct {
		KeyBindings []struct {
			KeyName  string
			Variants []struct{ KeyCode []string }
		}
	}
	if err := json.Unmarshal(bytes.TrimPrefix(data, []byte{0xef, 0xbb, 0xbf}), &controls); err != nil {
		return shotBinding{}
	}
	var b shotBinding
	for _, action := range controls.KeyBindings {
		if !strings.EqualFold(action.KeyName, "MakeScreenshot") {
			continue
		}
		b.Known = true
		for _, variant := range action.Variants {
			var parts []string
			printKey := false
			for _, code := range variant.KeyCode {
				code = strings.TrimSpace(code)
				switch strings.ToLower(code) {
				case "none", "":
					continue
				case "sysreq", "print", "printscreen", "print screen", "prtsc", "snapshot":
					code = "Print Screen"
					printKey = true
				case "insert":
					code = "Insert"
				case "leftshift":
					code = "Left Shift"
				case "rightshift":
					code = "Right Shift"
				case "leftcontrol":
					code = "Left Ctrl"
				case "rightcontrol":
					code = "Right Ctrl"
				case "leftalt":
					code = "Left Alt"
				case "rightalt":
					code = "Right Alt"
				}
				parts = append(parts, code)
			}
			label := strings.Join(parts, " + ")
			if label == "" || slices.Contains(b.Keys, label) {
				continue
			}
			b.Keys = append(b.Keys, label)
			if label == "Insert" {
				b.Insert = true
			}
			if printKey {
				b.PrintScreen = true
			} else if b.Preferred == "" {
				b.Preferred = label
			}
		}
	}
	if b.Preferred == "" && len(b.Keys) > 0 {
		b.Preferred = b.Keys[0]
	}
	return b
}

func readShotBinding(path string) shotBinding {
	f, err := os.Open(path)
	if err != nil {
		return shotBinding{}
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, 1<<20))
	if err != nil {
		return shotBinding{}
	}
	return parseShotBinding(data)
}

func (a *App) watchBindings(ctx context.Context) {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()
	var last *shotBinding
	for ctx.Err() == nil {
		next := readShotBinding(a.controls)
		if ctx.Err() != nil {
			return
		}
		if last == nil || last.Known != next.Known || !slices.Equal(last.Keys, next.Keys) {
			runtime.EventsEmit(a.ctx, "shotBinding", next)
			last = &next
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// Never turn an arbitrary binding into an automated key press.
func (a *App) canAutoInsert() bool {
	return a.autoInsert.Load() && readShotBinding(a.controls).Insert
}
