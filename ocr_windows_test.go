package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestEmbeddedReader(t *testing.T) {
	dir := t.TempDir()
	path, err := installOCRReader(dir)
	if err != nil || !bytes.HasPrefix(readerImage, []byte("MZ")) {
		t.Fatal("missing bundled OCR executable", err)
	}
	if err := os.WriteFile(path, []byte("stale"), 0600); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		name, err := installOCRReader(dir)
		data, readErr := os.ReadFile(name)
		if err != nil || readErr != nil || name != path || !bytes.Equal(data, readerImage) {
			t.Fatal("could not restore or reuse the bundled reader", err, readErr)
		}
	}
}

func TestOCRArchiveIsolation(t *testing.T) {
	dir := t.TempDir()
	tr := tracker{store: filepath.Join(dir, "routes-ocr.json"), legacyStore: filepath.Join(dir, "routes.json"), emit: func(string, any) {}}
	old := []byte(`[{"Start":1000,"End":9200,"Points":[{"At":2010}],"Outcome":"Killed"}]`)
	if err := os.WriteFile(tr.legacyStore, old, 0600); err != nil {
		t.Fatal(err)
	}
	tr.load()
	tr.history[1000].OCR = &OCRStats{NoKills: true}
	tr.history[2000] = &Raid{Start: 2000, End: 61000, OCR: &OCRStats{Outcome: "Survived"}}
	if !tr.publish() {
		t.Fatal("experimental archive not saved")
	}
	tr.load()
	stable, err := os.ReadFile(tr.legacyStore)
	if err != nil || string(stable) != string(old) || len(tr.history) != 2 || len(tr.history[1000].Points) != 1 || !tr.history[1000].OCR.NoKills || tr.history[2000].OCR.Outcome != "Survived" {
		t.Fatal("archives diverged")
	}
}
func TestOCRBridgeRejectsWrongRaidAndDisabled(t *testing.T) {
	a := App{ocrResults: make(chan OCRResult, 2)}
	if err := a.ConfigureOCR("visible", "auto"); err != nil {
		t.Fatal(err)
	}
	a.observeRaid("raid", &Raid{Start: 55})
	if a.SubmitOCR(OCRResult{Start: 54}) || !a.SubmitOCR(OCRResult{Start: 55}) {
		t.Fatal("invalid raid binding")
	}
	a.observeRaid("raidEnd", &Raid{Start: 55, End: 70})
	if a.ocrTarget.Load().until != 70+ocrWindowMS {
		t.Fatal("wrong interval")
	}
	a.ConfigureOCR("off", "auto")
	if a.SubmitOCR(OCRResult{Start: 55}) {
		t.Fatal("accepted after disable")
	}
	a.observeRaid("idle", nil)
	if a.ocrTarget.Load() != nil {
		t.Fatal("idle raid")
	}
}

func TestOCRStopsAtMainMenu(t *testing.T) {
	for _, scenario := range []string{"log end", "OCR end", "single poll"} {
		t.Run(scenario, func(t *testing.T) {
			dir := t.TempDir()
			a := App{ocrResults: make(chan OCRResult, 2)}
			if err := a.ConfigureOCR("visible", "auto"); err != nil {
				t.Fatal(err)
			}
			tr := tracker{dir: dir, store: filepath.Join(dir, "routes.json"),
				emit: a.observeRaid, stopOCR: func() { a.ocrTarget.Store(nil) }}
			tr.load()
			tm := time.Now().Truncate(time.Second).Add(-2 * time.Minute)
			start := tm.UnixMilli()
			sec := func(n int) time.Time { return tm.Add(time.Duration(n) * time.Second) }
			poll := func(n int, lines string) {
				t.Helper()
				writeOCRLog(t, dir, tm, lines)
				if err := tr.poll(sec(n).UnixMilli()); err != nil {
					t.Fatal(err)
				}
			}
			poll(1, "")
			if scenario == "OCR end" {
				at := sec(58).UnixMilli()
				tr.applyOCR(testOCRFrame(t, start, at, `{"type":"summary","outcome":"Survived"}`), at)
			}
			results := logLine(sec(60), "PrepareSelectedProfileLocally") +
				logLine(sec(61), "PrepareSelectedProfileLocally") +
				logLine(sec(61), "CompleteSelectedProfile") +
				logLine(sec(61), "CompleteSelectedProfile")
			if scenario != "single poll" {
				poll(62, results)
				if target := a.ocrTarget.Load(); target == nil || target.until == 0 {
					t.Fatal("stopped while results are visible")
				}
			}
			menu := results + logLine(sec(80), "PrepareSelectedProfileLocally") +
				logLine(sec(80), "CompleteSelectedProfile")
			poll(81, menu)
			if a.ocrTarget.Load() != nil || a.SubmitOCR(OCRResult{Start: start}) {
				t.Fatal("OCR still active in menu")
			}
			// A queued frame from the last results screen can still be saved.
			now := sec(81).UnixMilli()
			tr.applyOCR(testOCRFrame(t, start, now, `{"type":"statistics","ammoUsed":100}`), now)
			tr.applyOCR(testOCRFrame(t, start, sec(79).UnixMilli(), `{"type":"statistics","ammoUsed":6}`), now)
			if r := tr.history[start]; r == nil || r.OCR == nil || r.OCR.AmmoUsed == nil || *r.OCR.AmmoUsed != 6 {
				t.Fatal("incorrect cutoff for queued frames")
			}
			poll(90, menu)
			if a.ocrTarget.Load() != nil {
				t.Fatal("OCR restarted before the next raid")
			}
			poll(101, menu+logLine(sec(100), "GameStarted: online"))
			if target := a.ocrTarget.Load(); target == nil || target.start != sec(100).UnixMilli() ||
				target.until != 0 || tr.log.menuAt != 0 || tr.log.resultsLoaded {
				t.Fatal("next raid did not reset the OCR window")
			}
		})
	}
}
