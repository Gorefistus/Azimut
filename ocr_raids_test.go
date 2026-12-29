package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func testOCRTracker(t *testing.T, dir string, now int64, events map[string]int) *tracker {
	t.Helper()
	tr := &tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"), emit: func(k string, v any) { events[k]++ }}
	tr.load()
	if err := tr.poll(now); err != nil {
		t.Fatal(err)
	}
	return tr
}

func testOCRFrame(t *testing.T, start, now int64, data string) OCRResult {
	t.Helper()
	var f OCRResult
	if err := json.Unmarshal([]byte(data), &f); err != nil {
		t.Fatal(err)
	}
	f.Start = start
	f.ObservedAt = now
	return f
}

func writeOCRLog(t *testing.T, dir string, start time.Time, extra string) {
	t.Helper()
	data := logLine(start.Add(-time.Second), "scene preset path:maps/factory4_day_preset.bundle") + logLine(start, "GameStarted: online") + extra
	if err := os.WriteFile(filepath.Join(dir, "application_000.log"), []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestOCREndBeforeMenuAndLateLogOutcome(t *testing.T) {
	dir := t.TempDir()
	tm := time.Now().Truncate(time.Millisecond).Add(-time.Minute)
	start, now := tm.UnixMilli(), tm.Add(time.Minute).UnixMilli()
	writeOCRLog(t, dir, tm, "")
	events := map[string]int{}
	tr := testOCRTracker(t, dir, now, events)
	f := testOCRFrame(t, start, now, `{"type":"summary","outcome":"Survived","xp":335,"time":"00:00:54"}`)
	tr.applyOCR(f, now)
	tr.applyOCR(f, now)
	r := tr.history[start]
	if r == nil || !r.OCREnd || tr.log.active() != nil || r.End != now || r.OutcomeSource != "ocr" || r.Outcome != "Survived" || r.OCR == nil || *r.OCR.XP != 335 || r.OCR.Time != "00:00:54" || r.Points == nil {
		t.Fatal("missing summary without screenshots", r)
	}
	if events["raidEnd"] != 1 || events["ocrRaid"] != 1 {
		t.Fatal("repeated identical frame", events)
	}
	events = map[string]int{}
	tr = testOCRTracker(t, dir, now+1000, events)
	if tr.log.active() != nil || events["raid"] != 0 || tr.history[start].End != now || tr.history[start].OutcomeSource != "ocr" {
		t.Fatal("reopened raid after restart")
	}
	if err := os.WriteFile(filepath.Join(dir, "errors_000.log"), []byte(resultLog(tm.Add(62*time.Second), "Runner")), 0600); err != nil {
		t.Fatal(err)
	}
	writeOCRLog(t, dir, tm, logLine(tm.Add(70*time.Second), "PrepareSelectedProfileLocally"))
	if err := tr.poll(now + 12000); err != nil {
		t.Fatal(err)
	}
	tr.applyOCR(testOCRFrame(t, start, now+12000, `{"type":"summary","outcome":"Killed"}`), now+12000)
	r = tr.history[start]
	if events["raidEnd"] != 0 || events["ocrRaid"] != 1 || r.Outcome != "Runner" || r.OutcomeSource != "" || r.OCR.Outcome != "Survived" {
		t.Fatal("late log must win", r, events)
	}
	tr = testOCRTracker(t, dir, now+13000, map[string]int{})
	if r := tr.history[start]; r.End != now || r.Outcome != "Runner" || r.OCR == nil || *r.OCR.XP != 335 {
		t.Fatal("lost early end or authoritative outcome", r)
	}
}

func TestOCRScrollAndCounterPrecedence(t *testing.T) {
	dir := t.TempDir()
	tm := time.Now().Truncate(time.Millisecond).Add(-time.Minute)
	start, now := tm.UnixMilli(), tm.Add(time.Minute).UnixMilli()
	writeOCRLog(t, dir, tm, logLine(tm.Add(55*time.Second), "GameStopped"))
	events := map[string]int{}
	tr := testOCRTracker(t, dir, now, events)
	apply := func(data string) {
		now += 500
		tr.applyOCR(testOCRFrame(t, start, now, data), now)
	}
	apply(`{"type":"kills","incomplete":true,"entries":[{"number":2,"faction":"SCAV"},{"number":3,"faction":"USEC","weapon":"SVDS"}]}`)
	s := tr.history[start].OCR
	if !s.Incomplete || *s.Scav != 1 || *s.PMC != 1 || events["raidEnd"] != 0 {
		t.Fatal("partial page", s)
	}
	apply(`{"type":"kills","entries":[{"number":1,"faction":"BOSS"},{"number":2,"faction":"SCAV","weapon":"M4"},{"number":2,"faction":"SCAV","weapon":"M4"}]}`)
	apply(`{"type":"kills","entries":[{"number":3,"faction":"USEC","weapon":"SVDS"}]}`)
	s = tr.history[start].OCR
	if s.Incomplete || len(s.Entries) != 3 || s.Entries[1].Weapon != "M4" || *s.Boss != 1 || events["ocrRaid"] != 2 {
		t.Fatal("duplicate/overlapping rows", s, events)
	}
	apply(`{"type":"statistics","combat":{"scav":2,"headshots":1,"hits":9},"ammoUsed":12,"standing":0.01,"leastDamaged":"ГОЛОВА"}`)
	apply(`{"type":"statistics","combat":{"fatalHits":4},"bodyPartsLost":0}`)
	apply(`{"type":"kills","entries":[{"number":4,"faction":"BEAR"}]}`)
	tr = testOCRTracker(t, dir, now, events)
	s = tr.history[start].OCR
	if *s.PMC != 2 || *s.Scav != 2 || *s.Headshots != 1 || *s.Hits != 9 || *s.FatalHits != 4 || *s.BodyPartsLost != 0 || *s.AmmoUsed != 12 || *s.Standing != 0.01 || s.LeastDamaged != "ГОЛОВА" || !s.Incomplete {
		t.Fatal("counter precedence", s)
	}
	if events["ocrRaid"] != 5 {
		t.Fatal(events)
	}
}

func TestOCRRejectStaleAndMissingValues(t *testing.T) {
	dir := t.TempDir()
	tm := time.Now().Truncate(time.Millisecond).Add(-time.Minute)
	start, now := tm.UnixMilli(), tm.Add(time.Minute).UnixMilli()
	writeOCRLog(t, dir, tm, "")
	events := map[string]int{}
	tr := testOCRTracker(t, dir, now, events)
	for _, sample := range []string{
		`{"type":"summary","xp":91}`, `{"type":"summary","outcome":"Unknown"}`, `{"type":"kills","entries":[],"recognized":null}`,
		`{"type":"kills","entries":[{"number":1,"faction":"other"},{"number":-1,"faction":"SCAV"}]}`,
		`{"type":"statistics","ammoUsed":-1,"combat":{"scav":9999999}}`,
		`{"type":"exits"}`,
	} {
		tr.applyOCR(testOCRFrame(t, start, now, sample), now)
	}
	f := testOCRFrame(t, start, now, `{"type":"summary","outcome":"Survived"}`)
	tr.applyOCR(f, now+16000)
	tr.applyOCR(f, now-1)
	f.Start--
	tr.applyOCR(f, now)
	if tr.log.active() == nil || len(tr.history) != 0 || events["raidEnd"] != 0 {
		t.Fatal("accepted unusable frame")
	}
	tr.applyOCR(testOCRFrame(t, start, now, `{"type":"kills","entries":[{"number":7,"faction":"SCAV"}]}`), now)
	tr.applyOCR(testOCRFrame(t, start, now, `{"type":"kills","entries":[],"recognized":{"scav":0,"pmc":0,"boss":0}}`), now)
	tr.applyOCR(testOCRFrame(t, start, now, `{"type":"kills","entries":[{"number":3,"faction":"SCAV"}]}`), now)
	s := tr.history[start].OCR
	if !s.NoKills || *s.Scav != 0 || *s.PMC != 0 || *s.Boss != 0 || s.Incomplete || len(s.Entries) != 0 {
		t.Fatal("explicit empty table lost", s)
	}
	f.Start = start
	f.ObservedAt = now + ocrWindowMS + 1
	tr.applyOCR(f, f.ObservedAt)
	if tr.history[start].Outcome != "" {
		t.Fatal("stale badge")
	}
	writeOCRLog(t, dir, tm, logLine(tm.Add(61*time.Second), "GameStarted:"))
	if err := tr.poll(now + 1500); err != nil {
		t.Fatal(err)
	}
	f.ObservedAt = now + 1500
	tr.applyOCR(f, now+1500)
	if tr.history[start].Outcome != "" || tr.log.active() == nil || tr.log.active().OCR != nil {
		t.Fatal("leaked old frame into next raid")
	}
}

func TestTrackerConsumesOCRQueue(t *testing.T) {
	dir := t.TempDir()
	start := time.Now().Truncate(time.Millisecond).Add(-time.Minute)
	writeOCRLog(t, dir, start, "")
	frames := make(chan OCRResult, 1)
	frames <- testOCRFrame(t, start.UnixMilli(), time.Now().UnixMilli(), `{"type":"summary","outcome":"Killed"}`)
	received := make(chan struct{}, 1)
	tr := tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"), ocrResults: frames, emit: func(k string, v any) {
		if k == "ocrRaid" {
			received <- struct{}{}
		}
	}}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); tr.run(ctx) }()
	defer func() { cancel(); <-done }()
	select {
	case <-received:
	case <-time.After(5 * time.Second):
		t.Fatal("missing OCR update")
	}
}
