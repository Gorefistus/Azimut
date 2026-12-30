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

func TestDiagnosticReasons(t *testing.T) {
	dir := t.TempDir()
	tr := tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"), emit: func(string, any) {}}
	tr.load()
	tr.tick()
	if d := tr.snapshot(); d.LogState != "waiting" || d.Start != 0 {
		t.Fatal(d)
	}
	path := filepath.Join(dir, "application_000.log")
	tm := time.Now().Truncate(time.Millisecond).Add(-time.Minute)
	now := tm.UnixMilli()
	data := ""
	appendLines := func(lines string) TrackingDiagnostics {
		t.Helper()
		data += lines
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
		tr.tick()
		return tr.snapshot()
	}
	d := appendLines("2026-01-01 10:xx:00|1|Info|application|GameStarted: online\n")
	if !d.BadStart || d.LogFile != "application_000.log" || d.LogModified == 0 || d.LogState != "ready" {
		t.Fatal(d)
	}
	d = appendLines(logLine(tm, "scene preset path:maps/customs_preset.bundle"))
	if d.Pending != "customs" {
		t.Fatal(d)
	}
	shot := screenshot{Fix: Fix{At: now + 1000}}
	if tr.handleShot(shot) || tr.snapshot().PNGResult != "unverified" {
		t.Fatal(tr.snapshot())
	}
	d = appendLines(logLine(tm, "GameStarted: online"))
	if d.BadStart || d.Start != now || d.Map != "customs" || d.End != 0 || d.Pending != "" {
		t.Fatal(d)
	}
	check := func(at int64, reason string, saved bool) {
		t.Helper()
		shot.At = at
		if tr.handleShot(shot) != saved || tr.snapshot().PNGResult != reason {
			t.Fatal(tr.snapshot())
		}
	}
	check(now-1, "before", false)
	check(now+1000, "saved", true)
	check(now+1000, "duplicate", false)
	if tr.snapshot().LastPoint != now+1000 {
		t.Fatal(tr.snapshot())
	}
	d = appendLines(logLine(tm.Add(10*time.Second), "GameStopped"))
	if d.End != now+10000 || d.EndReason != "GameStopped" {
		t.Fatal(d)
	}
	appendLines(logLine(tm.Add(11*time.Second), "GameStarted: online"))
	check(now+12000, "unknown", false)
	tr.dir = filepath.Join(dir, "missing")
	tr.tick()
	if d = tr.snapshot(); d.LogState != "missing" || d.Start != 0 || d.LogFile != "" {
		t.Fatal(d)
	}
	if fileState(os.ErrPermission) != "denied" {
		t.Fatal("permission failure")
	}
}

func TestPNGRejectionDiagnostics(t *testing.T) {
	var rejected []string
	f := shotFeed{since: time.Now(), seen: make(map[string]time.Time), emit: func(k string, v any) {
		if k != "invalid" {
			t.Fatalf("unexpected %s", k)
		}
		rejected = append(rejected, v.(pngFailure).reason)
	}}
	f.record(example, f.since.Add(-time.Minute), true)
	f.record("other.png", f.since, false)
	f.record("2026-12-29[15-01]_1.00, 2.00, 3.00_0, 0, 0, 0.png", f.since, true)
	if strings.Join(rejected, ",") != "oldFile,filename,coordinates" {
		t.Fatal(rejected)
	}
}

func TestDiagnosticFeed(t *testing.T) {
	dir := t.TempDir()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	defer func() { cancel(); <-done }()
	a := App{}
	tr := tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"), emit: func(string, any) {}, report: a.diagnostics.Store}
	go func() { defer close(done); tr.run(ctx) }()
	wait := func(ready func(TrackingDiagnostics) bool) TrackingDiagnostics {
		t.Helper()
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			if d := a.Diagnostics(); ready(d) {
				return d
			}
			time.Sleep(25 * time.Millisecond)
		}
		t.Fatal("diagnostics timeout", a.Diagnostics())
		return TrackingDiagnostics{}
	}
	wait(func(d TrackingDiagnostics) bool { return d.FolderState == "ready" && d.Scanned > 0 && d.Checked > 0 })
	at := time.Now().Add(-time.Minute)
	log := filepath.Join(dir, "application_000.log")
	base := logLine(at, "scene preset path:maps/customs_preset.bundle")
	write := func(name, text string) {
		t.Helper()
		if err := os.WriteFile(name, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(log, base)
	write(filepath.Join(dir, "private-image.png"), "")
	wait(func(d TrackingDiagnostics) bool { return d.PNGResult == "filename" && d.Pending == "customs" })
	oldName := at.Add(-time.Hour).Format("2006-01-02[15-04]") + example[17:]
	write(filepath.Join(dir, oldName), "")
	wait(func(d TrackingDiagnostics) bool { return d.PNGResult == "unverified" && d.Start == 0 })
	write(log, base+logLine(at, "GameStarted: online"))
	d := wait(func(d TrackingDiagnostics) bool { return d.PNGResult == "recovered" && d.LastPoint == d.PNGAt })
	raw, err := json.Marshal(d)
	if err != nil || strings.Contains(string(raw), "private-image") || strings.Contains(string(raw), oldName) || strings.Contains(string(raw), "maps/") {
		t.Fatal(string(raw), err)
	}
}
