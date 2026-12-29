package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func resultLog(at time.Time, status string) string {
	return at.Format("2006-01-02 15:04:05.000") + "|1.0|Error" + stopRecord + status + " PlayTime:00:03:00 [GameOverSaveStatusReceived:False]\r\n"
}
func TestOutcomeEvidence(t *testing.T) {
	start := time.Now().Add(-time.Hour)
	j := journal{raids: []*Raid{{Start: start.UnixMilli(), End: start.Add(5 * time.Minute).UnixMilli()}}}
	for _, line := range []string{
		resultLog(start.Add(-time.Minute), "Killed"),
		resultLog(start.Add(8*time.Minute), "Survived"),
		resultLog(start, "Unknown"),
		logLine(start, "DeathScreen_Shown"),
		logLine(start, "ConnectionClient.ISession.OnDisconnect"),
		logLine(start, "GameStopped received. ExitStatus:Killed"),
	} {
		if j.resultLine(line) {
			t.Fatal("unreliable outcome")
		}
	}
	if !j.resultLine(resultLog(start.Add(3*time.Minute), "Transit")) || j.raids[0].Outcome != "Transit" {
		t.Fatal("missing transit")
	}
	if j.resultLine(resultLog(start.Add(4*time.Minute), "Killed")) {
		t.Fatal("overwrote completed event")
	}
}
func TestOutcomeLateLog(t *testing.T) {
	dir := t.TempDir()
	start := time.Now().Add(-time.Hour)
	path := filepath.Join(dir, "errors_000.log")
	write := func(file, data string) {
		t.Helper()
		if err := os.WriteFile(file, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(dir, "application_000.log"), logLine(start, "scene preset path:maps/customs_preset.bundle")+logLine(start, "GameStarted:")+logLine(start.Add(5*time.Minute), "PrepareSelectedProfileLocally"))
	shot := filepath.Join(dir, example)
	write(shot, "")
	if err := os.Chtimes(shot, start, start.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	var updates []string
	tr := tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"), emit: func(k string, v any) {
		if k == "history" && len(v.([]*Raid)) == 1 {
			updates = append(updates, v.([]*Raid)[0].Outcome)
		}
	}}
	tr.load()
	poll := func() {
		if err := tr.poll(time.Now().UnixMilli()); err != nil {
			t.Fatal(err)
		}
	}
	data := resultLog(start.Add(3*time.Minute), "Killed")
	write(path, data[:len(data)-1])
	poll()
	if len(updates) != 1 || updates[0] != "" {
		t.Fatal("partial line", updates)
	}
	write(path, data)
	poll()
	poll()
	if len(updates) != 2 || updates[1] != "Killed" {
		t.Fatal("late outcome", updates)
	}
	tr.load()
	if tr.history[start.UnixMilli()].Outcome != "Killed" {
		t.Fatal("outcome not persisted")
	}
}
