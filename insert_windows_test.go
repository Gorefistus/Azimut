package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
	"unsafe"
)

func TestInsertIntervalPreferences(t *testing.T) {
	a := App{config: filepath.Join(t.TempDir(), "folder.txt")}
	if readInsertInterval(a.config) != (insertInterval{15, 35}) {
		t.Fatal("wrong upgrade defaults")
	}
	if err := a.SetInsertInterval(5, 5); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []insertInterval{{4, 6}, {9, 8}, {-1, 5}, {5, 10801}} {
		if a.SetInsertInterval(invalid.Min, invalid.Max) == nil {
			t.Fatal("accepted", invalid)
		}
	}
	if got := readInsertInterval(a.config); got != (insertInterval{5, 5}) || a.interval() != got || a.autoInsert.Load() {
		t.Fatal("changed saved interval or enabled Insert", got)
	}
	ctx := context.Background()
	start := time.Now().Truncate(time.Millisecond)
	attempts := 0
	tr := tracker{state: "ready", currentSession: true, interval: a.interval,
		autoEnabled: func() bool { return true },
		pressInsert: func(context.Context, string, int64, func() bool) insertResult {
			attempts++
			return insertSent
		}}
	tr.log.raids = []*Raid{{Start: start.UnixMilli(), Map: "customs"}}
	var plan insertSchedule
	plan.update(ctx, &tr, true, start)
	first := plan.next
	plan.update(ctx, &tr, true, first)
	if plan.next.Sub(first) != 5*time.Second || attempts != 1 {
		t.Fatal("fixed interval", plan.next)
	}
	if err := a.SetInsertInterval(7, 11); err != nil {
		t.Fatal(err)
	}
	now := first.Add(time.Second)
	plan.update(ctx, &tr, true, now)
	if attempts != 1 {
		t.Fatal("editing the interval sent input")
	}
	for range 100 {
		if gap := plan.next.Sub(now); gap < 7*time.Second || gap > 11*time.Second || gap%time.Second != 0 {
			t.Fatal("custom seconds", gap)
		}
		now = plan.next
		plan.update(ctx, &tr, true, now)
	}
}

func TestInsertLoopWithFakeKeyboard(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "application_000.log")
	start := time.Now().Add(-4 * time.Second)
	data := logLine(start, "scene preset path:maps/customs_preset.bundle") + logLine(start, "GameStarted:")
	write := func() {
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	defer func() { cancel(); <-done }()
	schedule := make(chan int64, 8)
	press := make(chan time.Time, 4)
	tr := tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"),
		autoEnabled: func() bool { return true },
		pressInsert: func(context.Context, string, int64, func() bool) insertResult { press <- time.Now(); return insertSent },
		emit: func(k string, v any) {
			if k == "nextInsert" {
				schedule <- v.(int64)
			}
		},
	}
	go func() { defer close(done); tr.run(ctx) }()
	next := func() int64 {
		select {
		case v := <-schedule:
			return v
		case <-time.After(4 * time.Second):
			t.Fatal("no schedule update")
			return 0
		}
	}
	if next() != 0 {
		t.Fatal("initial state")
	}
	first := next()
	if d := first - start.UnixMilli(); d < 5000 || d > 13000 {
		t.Fatal("first delay", d)
	}
	select {
	case sent := <-press:
		if sent.UnixMilli() < first {
			t.Fatal("early dispatch")
		}
	case <-time.After(12 * time.Second):
		t.Fatal("no simulated press")
	}
	if d := next() - first; d < 15000 || d > 36000 {
		t.Fatal("repeat delay", d)
	}
	data += logLine(time.Now(), "PrepareSelectedProfileLocally")
	write()
	if next() != 0 {
		t.Fatal("timer still armed after end")
	}
}

func TestInsertSchedule(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	start := time.Now().Truncate(time.Millisecond)
	enabled := false
	attempts := 0
	result := insertSent
	run := &Raid{Start: start.UnixMilli(), Map: "customs"}
	tr := tracker{state: "ready", currentSession: true, autoEnabled: func() bool { return enabled }, emit: func(string, any) {},
		pressInsert: func(_ context.Context, _ string, at int64, _ func() bool) insertResult {
			if at != run.Start {
				t.Fatal("old raid")
			}
			attempts++
			return result
		}}
	var plan insertSchedule
	plan.update(ctx, &tr, true, start)
	if !plan.next.IsZero() {
		t.Fatal("started between raids")
	}
	tr.log.raids = []*Raid{run}
	plan.update(ctx, &tr, true, start)
	if !plan.next.IsZero() {
		t.Fatal("default off")
	}
	enabled = true
	plan.update(ctx, &tr, true, start.Add(time.Second))
	first := plan.next
	if d := first.Sub(start); d < 5*time.Second || d > 13*time.Second {
		t.Fatal(d)
	}
	plan.update(ctx, &tr, true, first.Add(-time.Millisecond))
	if attempts != 0 {
		t.Fatal("early")
	}
	for i := 1; i <= 20; i++ {
		at := plan.next
		if i == 3 {
			result = insertSkipped
		} else {
			result = insertSent
		}
		plan.update(ctx, &tr, true, at)
		plan.update(ctx, &tr, true, at)
		if attempts != i {
			t.Fatal("duplicate", attempts)
		}
		if d := plan.next.Sub(at); d < 15*time.Second || d > 35*time.Second {
			t.Fatal(d)
		}
	}
	now := plan.next.Add(10 * time.Second)
	plan.update(ctx, &tr, true, now)
	if attempts != 20 || !plan.next.After(now) {
		t.Fatal("late press")
	}
	run.End = plan.next.UnixMilli()
	plan.update(ctx, &tr, true, plan.next)
	if attempts != 20 || !plan.next.IsZero() {
		t.Fatal("press after end")
	}
	start = now.Add(time.Hour)
	run = &Raid{Start: start.UnixMilli(), Map: "woods"}
	tr.log.raids = append(tr.log.raids, run)
	plan.update(ctx, &tr, true, start)
	if d := plan.next.Sub(start); d < 5*time.Second || d > 13*time.Second {
		t.Fatal("reset first delay", d)
	}
	cancel()
	plan.update(ctx, &tr, true, plan.next)
	if !plan.next.IsZero() || attempts != 20 {
		t.Fatal("cancel")
	}
}

func TestInsertGuards(t *testing.T) {
	for _, test := range []string{"unknown", "logs", "session", "folder", "disabled", "GC", "outcome", "end", "timeout", "loading"} {
		t.Run(test, func(t *testing.T) {
			at := time.Now().Truncate(time.Millisecond)
			ctx := context.Background()
			enabled, ready := true, true
			run := &Raid{Map: "customs", Start: at.UnixMilli()}
			tr := tracker{state: "ready", currentSession: true, autoEnabled: func() bool { return enabled }, pressInsert: func(context.Context, string, int64, func() bool) insertResult {
				t.Fatal("unexpected press")
				return insertSent
			}}
			tr.log.raids = []*Raid{run}
			var plan insertSchedule
			plan.update(ctx, &tr, true, at)
			switch test {
			case "unknown":
				run.Map = "unknown"
			case "logs":
				tr.state = "missing"
			case "session":
				tr.currentSession = false
			case "folder":
				ready = false
			case "disabled":
				enabled = false
			case "GC":
				tr.log.line(at.Format("2006-01-02 15:04:05.000") + "|1|Info|application|GC mode switched to Enabled")
			case "outcome":
				run.Outcome = "Survived"
			case "end":
				tr.log.finish(at.UnixMilli() + 1)
			case "timeout":
				plan.next = at.Add(3 * time.Hour)
			case "loading":
				tr.log.line(at.Format("2006-01-02 15:04:05.000") + "|1|Info|application|scene preset path:maps/city_preset.bundle")
			}
			plan.update(ctx, &tr, ready, plan.next)
			if !plan.next.IsZero() {
				t.Fatal("timer still armed")
			}
		})
	}
}
func TestInsertTarget(t *testing.T) {
	const dir = `D:\EFT\build\Logs`
	const exe = `D:\EFT\build\EscapeFromTarkov.exe`
	if !gameMatches(dir, exe, 50, 100) || !gameMatches(dir+`\log_2026`, exe, 50, 100) {
		t.Fatal("expected current EFT")
	}
	if gameMatches(dir, exe, 110, 100) || gameMatches(dir, `C:\other\EscapeFromTarkov.exe`, 50, 100) || gameMatches(dir, `D:\EFT\build\EscapeFromTarkov_BE.exe`, 50, 100) {
		t.Fatal("unexpected target")
	}
	keys := insertKeys()
	if (unsafe.Sizeof(uintptr(0)) == 8 && unsafe.Sizeof(keys[0]) != 40) || keys[0].Key != 0x2d || keys[1].Key != 0x2d || keys[0].Flags != 1 || keys[1].Flags != 3 {
		t.Fatal("invalid Win32 key pair")
	}
}
