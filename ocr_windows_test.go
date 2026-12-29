package main

import (
	"os"
	"path/filepath"
	"testing"
)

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
