package main

import (
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"
)

func windowsLanguage() string {
	id, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetUserDefaultUILanguage").Call()
	// The low ten bits of a LANGID contain the primary language.
	if id&0x3ff == 0x19 {
		return "ru"
	}
	return "en"
}

func (a *App) SystemLanguage() string {
	return windowsLanguage()
}
func windowTitle(ru bool) string {
	if ru {
		return "Азимут — карта рейда"
	}
	return "Azimut — Raid map"
}
func (a *App) ApplyLanguage(lang string) {
	a.russian.Store(lang == "ru")
	runtime.WindowSetTitle(a.ctx, windowTitle(lang == "ru"))
}
