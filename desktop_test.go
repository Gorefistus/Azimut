//go:build integration && desktop && production

package main

import (
	"context"
	"os"
	"path/filepath"
	goruntime "runtime"
	"testing"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// Exercise the real Go -> WebView2 bridge using an isolated raid.
func TestDesktop(t *testing.T) {
	// Each Go test runs in a separate goroutine. Windows requires the
	// WebView and message loop to stay on the same thread.
	goruntime.LockOSThread()
	defer goruntime.UnlockOSThread()
	dir := t.TempDir()
	path := filepath.Join(dir, "application_000.log")
	start := time.Now().Add(-time.Minute)
	data := logLine(start, "Session mode: Pve") + logLine(start, "CompleteSelectedProfile ProfileId:111111111111111111111111") +
		logLine(start, "scene preset path:maps/customs_preset.bundle rcid:bigmap.scenespreset.asset") + logLine(start, "TRACE-NetworkGameCreate profileStatus: 'Profileid: 222222222222222222222222, Location: bigmap'") + logLine(start, "GameStarted:")
	if err := os.WriteFile(filepath.Join(dir, "push-notifications_000.log"), []byte(notification(start, 10, "description")), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	app := &App{folder: dir, logs: dir, config: filepath.Join(dir, "folder.txt")}
	app.cleanup.Store(recycleShots)
	testImage := filepath.Join(dir, time.Now().Format("2006-01-02[15-04]")+example[17:])
	passed := make(chan bool, 1)
	err := wails.Run(&options.App{
		Title: "Azimut integration", Width: 1200, Height: 790, StartHidden: true,
		Windows:     &windows.Options{WebviewUserDataPath: filepath.Join(dir, "view")},
		AssetServer: &assetserver.Options{Assets: assets}, Bind: []interface{}{app},
		OnStartup: func(ctx context.Context) { app.ctx = ctx },
		OnDomReady: func(ctx context.Context) {
			runtime.EventsOnce(ctx, "test:ready", func(...interface{}) {
				if err := os.WriteFile(testImage, []byte("Azimut temporary test"), 0600); err != nil {
					t.Error(err)
				}
			})
			runtime.EventsOnce(ctx, "test:pass", func(...interface{}) { passed <- true; runtime.Quit(ctx) })
			runtime.EventsOnce(ctx, "test:end", func(...interface{}) {
				if err := os.WriteFile(filepath.Join(dir, "errors_000.log"), []byte(resultLog(time.Now(), "Survived")), 0600); err != nil {
					t.Error(err)
				}
				if err := os.WriteFile(path, []byte(data+logLine(time.Now(), "PrepareSelectedProfileLocally ProfileId:test")), 0600); err != nil {
					t.Error(err)
				}
			})
			runtime.WindowExecJS(ctx, `
    const ru=()=>document.documentElement.lang==='ru'
    let stage = 0;
    const poll = setInterval(()=>{
     const source=document.querySelector('.source')?.innerText || '';
     const pos=document.querySelector('.player') && document.querySelector('.fix')?.innerText.includes('208.0')
     const scav=document.querySelector('.leftCorner .chosen')?.innerText.includes(ru()?'Дикий':'Scav')
     if(stage===0 && scav && source.includes(ru()?'В рейде':'In raid')&&document.querySelector('.point.quest')&&document.querySelector('.raidBanner.start')){stage++;window.runtime.EventsEmit('test:ready')}
     if(stage===1 && pos && document.querySelector('.nearby')&&document.querySelector('.shotPing')){stage++;window.runtime.EventsEmit('test:end')}
     if(stage===2 && !pos && source.includes(ru()?'Между рейдами':'Between raids')&&document.querySelector('.report[open] .outcome.Survived')){stage++;document.querySelector('.report [title="Закрыть итоги"], .report [title="Close summary"]').click()}
     if(stage===3 && !document.querySelector('.report')){stage++;document.querySelector('[title="История рейдов"], [title="Raid history"]').click()}
     if(stage===4 && document.querySelector('.historyRow .outcome.Survived')){stage++;document.querySelector('.past').click()}
     if(stage===5 && scav && pos && source.includes(ru()?'Архив':'History')){
       stage++
       window.go.main.App.Diagnostics().then(d=>{
         if(d.LogState==='ready' && d.LogFile==='application_000.log' && d.FolderState==='ready' &&
            d.Map==='customs' && d.Start && d.End && d.EndReason==='PrepareSelectedProfileLocally' &&
            d.PNGResult==='saved' && d.PNGAt===d.LastPoint){
           clearInterval(poll);window.runtime.EventsEmit('test:pass')
         }else{stage=5}
       })
     }
    },100);
   `)
			time.AfterFunc(12*time.Second, func() { runtime.Quit(ctx) })
		},
		OnShutdown: func(context.Context) {
			app.mu.Lock()
			defer app.mu.Unlock()
			if app.stop != nil {
				app.stop()
			}
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-passed:
		if _, err := os.Stat(testImage); !os.IsNotExist(err) {
			t.Fatal("temporary test image was not recycled", err)
		}
	default:
		t.Fatal("WebView2 did not complete the raid and archive cycle")
	}
}
