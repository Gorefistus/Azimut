package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDashboardLogs(t *testing.T) {
	dir := t.TempDir()
	now := time.Now().Truncate(time.Second)
	app := filepath.Join(dir, "application_000.log")
	data := logLine(now.Add(-time.Hour), "Session mode: PvpSeason") + logLine(now.Add(-50*time.Minute), "scene preset path:maps/customs_preset.bundle") + logLine(now.Add(-49*time.Minute), "GameStarted:")
	var stats []*Raid
	tr := tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"), emit: func(k string, v any) {
		if k == "logRaids" {
			stats = v.([]*Raid)
		}
	}}
	tr.load()
	poll := func() {
		t.Helper()
		if err := os.WriteFile(app, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
		if err := tr.poll(now.UnixMilli()); err != nil {
			t.Fatal(err)
		}
	}
	poll()
	if len(stats) != 0 {
		t.Fatal("counted live raid")
	}
	data += logLine(now.Add(-time.Minute), "PrepareSelectedProfileLocally")
	poll()
	if len(stats) != 1 || stats[0].Mode != "PvpSeason" || len(tr.history) != 0 {
		t.Fatal("log-only raid missing or in archive")
	}
}
func TestLocalHQ(t *testing.T) {
	if os.Getenv("AZIMUT_HQ_PREVIEW") != "1" {
		t.Skip("requires local game data")
	}
	dir := t.TempDir()
	saved, err := os.ReadFile(filepath.Join(os.Getenv("APPDATA"), "AzimutCustoms", "routes.json"))
	if err != nil {
		t.Fatal(err)
	}
	store := filepath.Join(dir, "routes.json")
	if err := os.WriteFile(store, saved, 0600); err != nil {
		t.Fatal(err)
	}
	view := map[string]any{}
	tr := tracker{dir: findLogs(), shots: dir, store: store, emit: func(k string, v any) {
		switch k {
		case "history", "logRaids", "mode", "quests", "seasonStart":
			view[k] = v
		}
	}}
	tr.load()
	if err := tr.poll(time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(view)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(".work/hq-preview.json", data, 0600); err != nil {
		t.Fatal(err)
	}
}
