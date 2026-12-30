package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const loadCustoms = "scene preset path:maps/customs_preset.bundle"

func TestStartMarkers(t *testing.T) {
	now := time.Now().Truncate(time.Millisecond)
	for _, tt := range []struct {
		name  string
		lines []string
		want  string
	}{
		{"normal", []string{"GameSpawned:", "GameStarting:", "GameStarted:", networkStart}, "GameStarted"},
		{"trace", []string{"TRACE-NetworkGameCreate 5", networkStart, "GameStarted:"}, networkStart},
		{"other stages", []string{"TRACE-NetworkGameCreate 60", "TRACE-NetworkGameCreate 5", "PlayerSpawnEvent", "GameSpawn:"}, ""},
		{"alone", []string{"GameSpawned:"}, ""},
		{"reverse", []string{"GameStarting:", "GameSpawned:"}, ""},
		{"cancelled", []string{"GameSpawned:", "GameStarting:", "PrepareSelectedProfileLocally", networkStart}, ""},
		{"new map", []string{"GameSpawned:", "GameStarting:", "scene preset path:maps/woods_preset.bundle"}, ""},
		{"pair", []string{"GameSpawned:", "GameStarting:"}, pairedStart},
	} {
		t.Run(tt.name, func(t *testing.T) {
			j := journal{}
			j.line(strings.TrimSpace(logLine(now.Add(-time.Minute), loadCustoms)))
			for _, msg := range tt.lines {
				j.line(strings.TrimSpace(logLine(now, msg)))
			}
			j.tryProvisional(now.UnixMilli() + startGraceMS - 1)
			if tt.want == pairedStart && j.active() != nil {
				t.Fatal("opened before grace period")
			}
			j.tryProvisional(now.UnixMilli() + startGraceMS)
			if tt.want == "" {
				if len(j.raids) != 0 {
					t.Fatal("unexpected start")
				}
				return
			}
			if len(j.raids) != 1 || j.active().StartSource != tt.want || j.active().Map != "customs" {
				t.Fatal(j.raids)
			}
		})
	}
}

func TestStartConfirmation(t *testing.T) {
	now := time.Now().Truncate(time.Millisecond)
	start := now.Add(-30 * time.Second)
	dir := t.TempDir()
	path := filepath.Join(dir, "application_000.log")
	data := logLine(start.Add(-time.Minute), loadCustoms) + logLine(start, "GameSpawned:") + logLine(start, "GameStarting:")
	if err := os.WriteFile(path, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	events := map[string]int{}
	tr := testOCRTracker(t, dir, start.UnixMilli(), events)
	tr.checkLog(nil)
	if d := tr.snapshot(); d.StartingAt != start.UnixMilli() || d.Start != 0 {
		t.Fatal(d)
	}
	tr.tick()
	tr.autoEnabled = func() bool { return true }
	tr.pressInsert = func(context.Context, string, int64, func() bool) insertResult {
		t.Fatal("unexpected input")
		return insertSkipped
	}
	var plan insertSchedule
	if tr.log.active() == nil || !tr.log.active().provisional() || plan.update(context.Background(), tr, true, now) {
		t.Fatal(tr.snapshot())
	}
	data += logLine(start.Add(time.Second), "GameStarted:") + logLine(start.Add(time.Second), networkStart)
	if err := os.WriteFile(path, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	tr.tick()
	if d := tr.snapshot(); d.StartSource != pairedStart || d.ConfirmedBy != "GameStarted" || events["raid"] != 1 || d.Start != start.UnixMilli() {
		t.Fatal(d, events)
	}
	if !plan.update(context.Background(), tr, true, now) || plan.next.Before(now.Add(5*time.Second)) {
		t.Fatal(plan)
	}
}

func TestLivePNGStart(t *testing.T) {
	for _, variant := range []string{"PNG", "early pair", "provisional"} {
		t.Run(variant, func(t *testing.T) {
			now := time.Now().Truncate(time.Millisecond)
			dir := t.TempDir()
			path := filepath.Join(dir, "application_000.log")
			data := logLine(now.Add(-time.Minute), loadCustoms)
			want := shotStart
			if variant != "PNG" {
				want = pairedStart
				at := now.Add(-2 * time.Second)
				if variant == "provisional" {
					at = now.Add(-30 * time.Second)
				}
				data += logLine(at, "GameSpawned:") + logLine(at, "GameStarting:")
			}
			write := func() {
				if err := os.WriteFile(path, []byte(data), 0600); err != nil {
					t.Fatal(err)
				}
			}
			write()
			events := map[string]int{}
			tr := testOCRTracker(t, dir, now.UnixMilli(), events)
			tr.checkLog(nil)
			name := now.Format("2006-01-02[15-04]") + example[17:]
			shot := func(name string) screenshot {
				p, err := parsePosition(name)
				if err != nil {
					t.Fatal(err)
				}
				return screenshot{Fix{p, now.UnixMilli()}, name}
			}
			if tr.handleShot(shot(strings.Replace(name, "208.00", "9000.00", 1))) || tr.snapshot().PNGResult != "outside" {
				t.Fatal(tr.snapshot())
			}
			if !tr.handleShot(shot(name)) {
				t.Fatal(tr.snapshot())
			}
			d := tr.snapshot()
			if d.StartSource != want || d.PNGResult != "saved" || d.LastPoint != now.UnixMilli() || (want == pairedStart && d.ConfirmedBy != shotStart) {
				t.Fatal(d)
			}
			if variant == "PNG" {
				data += logLine(now.Add(-time.Second), "GameStarted:")
				write()
				tr.tick()
			}
			if events["raid"] != 1 || events["shot"] != 1 || len(tr.log.raids) != 1 {
				t.Fatal(events)
			}
			// No PNG on disk. A restart must recover the same archive key.
			tr = testOCRTracker(t, dir, now.UnixMilli(), map[string]int{})
			tr.checkLog(nil)
			if r := tr.log.active(); r == nil || r.Start != d.Start || len(r.Points) != 1 || len(tr.history) != 1 || r.StartSource != want || r.provisional() {
				t.Fatal(tr.snapshot())
			}
			data += logLine(now, "GameStopped")
			write()
			tr.tick()
			if tr.handleShot(shot(name)) || tr.snapshot().PNGResult != "noRaid" || tr.snapshot().StartSource != want {
				t.Fatal(tr.snapshot())
			}
		})
	}
}
