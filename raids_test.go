package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestKeepUnsavedScreenshot(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "application_000.log")
	start := time.Now().Add(-time.Minute)
	if err := os.WriteFile(path, []byte(logLine(start, "scene preset path:maps/customs_preset.bundle")+logLine(start, "GameStarted:")), 0600); err != nil {
		t.Fatal(err)
	}
	archive := filepath.Join(dir, "routes.json")
	if err := os.WriteFile(archive, []byte("damaged"), 0600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	defer func() { cancel(); <-done }()
	events := make(chan string, 16)
	tr := tracker{dir: dir, shots: dir, store: archive, cleanup: func() string { return deleteShots }, emit: func(k string, v any) { events <- k }}
	go func() { defer close(done); tr.run(ctx) }()
	wait := func(key string) {
		timer := time.NewTimer(4 * time.Second)
		defer timer.Stop()
		for {
			select {
			case k := <-events:
				if k == key {
					return
				}
			case <-timer.C:
				t.Fatal("timeout", key)
			}
		}
	}
	wait("status")
	png := filepath.Join(dir, time.Now().Format("2006-01-02[15-04]")+example[17:])
	if err := os.WriteFile(png, testScreenshot(t), 0600); err != nil {
		t.Fatal(err)
	}
	wait("shot")
	time.Sleep(350 * time.Millisecond)
	cancel()
	<-done
	if data, err := os.ReadFile(archive); err != nil || string(data) != "damaged" {
		t.Fatal("overwrote unreadable archive")
	}
	if _, err := os.Stat(png); err != nil {
		t.Fatal(err)
	}
}

func logLine(at time.Time, msg string) string {
	return at.Format("2006-01-02 15:04:05.000") + "|1.4|Info|application|" + msg + "\r\n"
}

func TestRaidReplay(t *testing.T) {
	dir := t.TempDir()
	start := time.Date(2026, 1, 1, 9, 10, 0, 123000000, time.Local)
	path := filepath.Join(dir, "application_000.log")
	write := func(path, s string) {
		if err := os.WriteFile(path, []byte(s), 0600); err != nil {
			t.Fatal(err)
		}
	}
	shot := filepath.Join(dir, example)
	write(shot, "")
	at := start.Add(time.Minute)
	if err := os.Chtimes(shot, at, at); err != nil {
		t.Fatal(err)
	}
	base := logLine(start.Add(-time.Minute), "scene preset path:maps/customs_preset.bundle rcid:bigmap.scenespreset.asset") + logLine(start, "GameStarted: online")
	write(path, base[:len(base)-1])
	events := map[string]int{}
	tr := tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"), emit: func(k string, v any) {
		events[k]++
		if k == "raidEnd" {
			r := v.(*Raid)
			if r.End-r.Start != 600000 || len(r.Points) != 1 || r.Map != "customs" {
				t.Fatal("bad summary", r)
			}
		}
	}}
	poll := func() {
		if err := tr.poll(start.Add(time.Hour).UnixMilli()); err != nil {
			t.Fatal(err)
		}
	}
	tr.load()
	poll()
	if tr.log.active() != nil {
		t.Fatal("incomplete line")
	}
	write(path, base)
	poll()
	poll()
	if events["raid"] != 1 || tr.log.active().Map != "customs" {
		t.Fatal(events)
	}
	tr = tracker{dir: dir, shots: dir, store: tr.store, emit: tr.emit}
	tr.load()
	poll()
	active := tr.log.active()
	if len(active.Points) != 1 || active.Points[0].At != at.UnixMilli() {
		t.Fatal("mid-raid recovery", active)
	}
	write(path, base+logLine(start.Add(10*time.Minute), "PrepareSelectedProfileLocally ProfileId:test"))
	poll()
	if tr.log.active() != nil || events["raidEnd"] != 1 || active.End == 0 {
		t.Fatal(events)
	}
	write(filepath.Join(dir, "application_001.log"), logLine(start.Add(20*time.Minute), "TRACE-NetworkGameCreate profileStatus Location: Woods,")+logLine(start.Add(21*time.Minute), "GameStarted:"))
	poll()
	if r := tr.log.active(); r == nil || r.Map != "woods" || len(r.Points) != 0 {
		t.Fatal("second raid", r)
	}
	tr = tracker{dir: dir, shots: t.TempDir(), store: tr.store, emit: tr.emit}
	tr.load()
	poll()
	if r := tr.history[start.UnixMilli()]; len(tr.history) != 1 || r == nil || len(r.Points) != 1 || r.End == 0 {
		t.Fatal("lost archive")
	}
}
func TestLocalReplay(t *testing.T) {
	if os.Getenv("AZIMUT_VERIFY_LOCAL") != "1" {
		t.Skip("requires local game data")
	}
	quests := map[string]int{}
	tr := tracker{dir: findLogs(), shots: filepath.Join(documents(), "Escape from Tarkov", "Screenshots"), store: filepath.Join(t.TempDir(), "routes.json"), emit: func(k string, v any) {
		if k == "quests" {
			for _, q := range v.([]questChange) {
				quests[q.Mode]++
			}
		}
	}}
	if data, err := os.ReadFile(filepath.Join(os.Getenv("APPDATA"), "AzimutCustoms", "routes.json")); err == nil {
		if err := os.WriteFile(tr.store, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	tr.load()
	if err := tr.poll(time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	t.Log("raids", len(tr.log.raids), "with points", len(tr.history), "active", tr.log.active() != nil)
	counts := map[string]int{}
	outcomes := map[string]int{}
	for _, r := range tr.log.raids {
		counts[r.Mode+" "+r.Side]++
		if r.Outcome != "" {
			outcomes[r.Outcome]++
		}
	}
	t.Log("explicit outcomes", outcomes)
	for _, r := range tr.history {
		t.Log("route", time.UnixMilli(r.Start).Format("02 Jan 15:04"), r.Map, r.Side, r.Outcome)
	}
	t.Log("raids", counts, "quest updates", quests, "mode", tr.mode)
	if tr.seasonStart > 0 {
		t.Log("seasonal profile created", time.UnixMilli(tr.seasonStart).Format(time.DateTime))
	}
	var last *Raid
	for _, r := range tr.history {
		if r.End > 0 && (last == nil || last.Start < r.Start) {
			last = r
		}
	}
	if last == nil {
		t.Fatal("no routes")
	}
	t.Log(last.Map, last.Mode, last.Side, time.UnixMilli(last.Start).Format("15:04:05"), time.UnixMilli(last.End).Format("15:04:05"), len(last.Points))
	if os.Getenv("AZIMUT_TEST_PREVIEW") == "1" {
		data, _ := json.Marshal(last)
		name := ".work/localhistory.json"
		if last.Side == "scav" {
			name = ".work/scavhistory.json"
		}
		if err := os.WriteFile(name, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
}

func TestCleanupSetting(t *testing.T) {
	app := App{config: filepath.Join(t.TempDir(), "folder.txt")}
	if readCleanup(app.config) != recycleShots {
		t.Fatal("cleanup default")
	}
	for _, mode := range []string{keepShots, recycleShots, deleteShots, keepShots} {
		if err := app.SetCleanup(mode); err != nil || readCleanup(app.config) != mode || app.cleanupMode() != mode {
			t.Fatal(mode, err)
		}
	}
	if app.SetCleanup("invalid") == nil || app.cleanupMode() != keepShots {
		t.Fatal("invalid setting")
	}
	now := time.Now()
	pos, _ := parsePosition(example)
	name := now.Format("2006-01-02[15-04]") + example[17:]
	if !freshShot(screenshot{Fix{pos, now.UnixMilli()}, name}) {
		t.Fatal("valid screenshot", name)
	}
	for _, s := range []string{"foo.png", filepath.Join("other", name), strings.Replace(name, "208.00", "185.00", 1), now.Add(-time.Hour).Format("2006-01-02[15-04]") + example[17:]} {
		if freshShot(screenshot{Fix{pos, now.UnixMilli()}, s}) {
			t.Fatal("unsafe cleanup", s)
		}
	}
}
