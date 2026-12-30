package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestFirstRunSurvivesUpgradeAndRestart(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "AzimutCustoms")
	start := time.Now().UnixMilli()
	first := firstRunTime(dir)
	if first < start || first > time.Now().UnixMilli() {
		t.Fatal("invalid first launch", first)
	}
	if _, err := os.Stat(filepath.Join(dir, "first-run.txt")); err != nil {
		t.Fatal(err)
	}
	time.Sleep(25 * time.Millisecond)
	if again := firstRunTime(dir); again != first {
		t.Fatal("changed on restart", first, again)
	}
	// Legacy profile exists already. Updating must not reset history to today.
	if upgrade := firstRunTime(root); upgrade > first || upgrade <= 0 {
		t.Fatal("lost original profile creation time", upgrade, first)
	}
}

func TestLiveLateStart(t *testing.T) {
	dir := t.TempDir()
	tm := time.Now().Truncate(time.Millisecond).Add(-time.Minute)
	log := filepath.Join(dir, "application_000.log")
	base := logLine(tm, "scene preset path:maps/customs_preset.bundle")
	write := func(path, text string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(log, base)
	events := map[string]int{}
	tr := testOCRTracker(t, dir, time.Now().UnixMilli(), events)
	write(filepath.Join(dir, example), "test screenshot")
	if err := tr.poll(time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	write(log, base+logLine(tm.Add(time.Second), "GameStarted: online"))
	for range 2 {
		if err := tr.poll(time.Now().UnixMilli()); err != nil {
			t.Fatal(err)
		}
	}
	r := tr.log.active()
	if r == nil || len(r.Points) != 1 || events["raid"] != 1 || tr.history[r.Start] != r {
		t.Fatal("missed screenshot before delayed game start", r, events)
	}
}

func TestLiveMissedNotifications(t *testing.T) {
	dir := t.TempDir()
	at := time.Now().Add(-time.Second)
	old := filepath.Join(dir, strings.Replace(example, "208.00", "207.00", 1))
	if err := os.WriteFile(old, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(old, at, at); err != nil {
		t.Fatal(err)
	}
	var seen []string
	f := shotFeed{dir: dir, since: time.Now(), seen: make(map[string]time.Time), emit: func(k string, v any) {
		if k == "shot" {
			seen = append(seen, v.(screenshot).name)
		}
	}}
	// No watcher: only the periodic scan sees this file.
	path := filepath.Join(dir, example)
	if err := os.WriteFile(path, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := f.scan(); err != nil {
		t.Fatal(err)
	}
	stat, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	f.record(example, stat.ModTime(), true)
	f.record(example, stat.ModTime().Add(100*time.Millisecond), true)
	if err := f.scan(); err != nil {
		t.Fatal(err)
	}
	if len(seen) != 1 || seen[0] != example {
		t.Fatal("lost, stale or duplicate shot", seen)
	}
}

func TestLiveLogsCreatedAfterAppLaunch(t *testing.T) {
	dir := t.TempDir()
	logs := filepath.Join(dir, "build", "Logs")
	detected := filepath.Join(dir, "missing")
	tr := tracker{dir: detected, shots: dir, store: filepath.Join(dir, "routes.json"), discoverLogs: func() string { return detected }, emit: func(string, any) {}}
	tr.load()
	tr.tick()
	if tr.state != "missing" {
		t.Fatal(tr.state)
	}
	detected = logs
	session := filepath.Join(logs, "log_2026.01.01_01-00-00_1.2")
	if err := os.MkdirAll(session, 0700); err != nil {
		t.Fatal(err)
	}
	tr.nextDiscovery = time.Time{}
	tr.tick()
	if tr.state != "waiting" || tr.dir != logs {
		t.Fatal(tr.state, tr.dir)
	}
	// Keep EFT's writer open across polls and split a line between writes.
	file, err := os.Create(filepath.Join(session, "application_000.log"))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	start := time.Now().Add(-time.Minute)
	data := logLine(start, "scene preset path:maps/customs_preset.bundle") + logLine(start, "GameStarted:")
	if _, err := file.WriteString(data[:len(data)-1]); err != nil {
		t.Fatal(err)
	}
	tr.tick()
	if tr.log.active() != nil {
		t.Fatal("partial line read")
	}
	if _, err := file.WriteString("\n"); err != nil {
		t.Fatal(err)
	}
	tr.tick()
	if r := tr.log.active(); r == nil || r.Map != "customs" {
		t.Fatal("missed live start", r)
	}
	if _, err := file.WriteString(logLine(time.Now(), "GameStopped")); err != nil {
		t.Fatal(err)
	}
	tr.tick()
	if tr.log.active() != nil {
		t.Fatal("missed live end")
	}
}

func TestLiveSessionFolderSwitch(t *testing.T) {
	root := filepath.Join(t.TempDir(), "Logs")
	old := filepath.Join(root, "log_2026.01.01_01-00-00_1.2")
	next := filepath.Join(root, "log_2026.01.01_02-00-00_1.2")
	if err := os.MkdirAll(old, 0700); err != nil {
		t.Fatal(err)
	}
	tm := time.Now().Truncate(time.Second).Add(-time.Minute)
	writeOCRLog(t, old, tm, logLine(tm.Add(time.Second), "GameStopped"))
	events := map[string]int{}
	tr := testOCRTracker(t, old, time.Now().UnixMilli(), events)
	if err := os.Mkdir(next, 0700); err != nil {
		t.Fatal(err)
	}
	if err := tr.poll(time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	writeOCRLog(t, next, tm.Add(15*time.Second), "")
	if err := tr.poll(time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	if tr.lastDir != next || tr.log.active() == nil || events["raid"] != 1 {
		t.Fatal("stuck on previous session", tr.lastDir, events)
	}
}

func TestLiveFolderCreatedWithSeveralShots(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "Screenshots")
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	events := make(chan string, 16)
	go func() {
		defer close(done)
		watch(ctx, dir, func(k string, v any) {
			switch k {
			case "status":
				events <- v.(Status).State
			case "shot":
				events <- v.(screenshot).name
			}
		})
	}()
	defer func() { cancel(); <-done }()
	next := func() string {
		t.Helper()
		select {
		case v := <-events:
			return v
		case <-time.After(5 * time.Second):
			t.Fatal("no watcher event")
			return ""
		}
	}
	if v := next(); v != "missing" {
		t.Fatal(v)
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	names := []string{example, strings.Replace(example, "208.00", "209.00", 1)}
	for _, name := range names {
		if err := os.WriteFile(filepath.Join(dir, name), nil, 0600); err != nil {
			t.Fatal(err)
		}
		time.Sleep(25 * time.Millisecond)
	}
	for _, want := range append(names, "ready") {
		if got := next(); got != want {
			t.Fatalf("expected %s, got %s", want, got)
		}
	}
}
