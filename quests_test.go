package main

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func notification(at time.Time, kind int, template string) string {
	return at.Format("2006-01-02 15:04:05.000") + "|1.4|Info|push-notifications|Got notification | ChatMessageReceived\r\n" + fmt.Sprintf("{\n  \"type\":\"new_message\",\n  \"message\":{\"type\":%d,\"templateId\":\"5936da9e86f7742d65037edf %s\"}\n}\n", kind, template)
}
func TestSeasonProfileBoundary(t *testing.T) {
	dir := t.TempDir()
	at := time.Now().Truncate(time.Second).Add(-time.Hour)
	write := func(file, data string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, file+"_000.log"), []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	stamp := func(n int) time.Time { return at.Add(time.Duration(n) * time.Minute) }
	created := func(n int) string {
		return stamp(n).Format("2006-01-02 15:04:05.000") + "|1.4|Info|backend|<--- Response HTTPS, id [1]: URL: https://example.invalid/client/game/profile/create, DownloadSeconds: 1.0\n"
	}
	app := logLine(at, "Session mode: PvpSeason") + logLine(stamp(1), "CompleteSelectedProfile") + logLine(stamp(4), "CompleteSelectedProfile") + logLine(stamp(6), "Session mode: Pve") + logLine(stamp(7), "CompleteSelectedProfile")
	write("application", app)
	write("backend", created(1)+created(4)+created(7))
	write("push-notifications", notification(stamp(2), 10, "description")+notification(stamp(5), 12, "successMessageText")+notification(stamp(8), 10, "description"))
	var changes []questChange
	var boundaries []int64
	tr := tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"), emit: func(k string, v any) {
		if k == "seasonStart" {
			boundaries = append(boundaries, v.(int64))
		}
		if k == "quests" {
			changes = append(changes, v.([]questChange)...)
		}
	}}
	tr.load()
	poll := func() {
		t.Helper()
		if err := tr.poll(time.Now().UnixMilli()); err != nil {
			t.Fatal(err)
		}
	}
	poll()
	poll()
	if len(changes) != 2 || changes[0].Status != "done" || changes[1].Mode != "Pve" || len(boundaries) != 1 || boundaries[0] != stamp(4).UnixMilli() {
		t.Fatal(changes, boundaries)
	}
	app += logLine(stamp(10), "Session mode: PvpSeason")
	write("application", app)
	write("backend", created(1)+created(4)+created(7)+created(11))
	poll()
	if len(boundaries) != 1 {
		t.Fatal("unconfirmed profile")
	}
	write("application", app+logLine(stamp(12), "CompleteSelectedProfile"))
	poll()
	if len(boundaries) != 2 || boundaries[1] != stamp(11).UnixMilli() {
		t.Fatal(boundaries)
	}
}
func TestModeChanges(t *testing.T) {
	dir := t.TempDir()
	at := time.Now().Add(-time.Hour)
	app, feed := filepath.Join(dir, "application_000.log"), filepath.Join(dir, "push-notifications_000.log")
	write := func(path, s string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(s), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(app, logLine(at, "Session mode: Regular")+logLine(at.Add(time.Minute), "Session mode: PvpSeason")+logLine(at.Add(2*time.Minute), "Session mode: Pve")+logLine(at.Add(4*time.Minute), "scene preset path:maps/customs_preset.bundle")+logLine(at.Add(5*time.Minute), "GameStarted:"))
	messages := notification(at.Add(-time.Minute), 10, "description") + notification(at, 10, "description") + notification(at.Add(time.Minute), 12, "successMessageText") + notification(at.Add(2*time.Minute), 11, "failMessageText") + notification(at.Add(3*time.Minute), 9, "description")
	write(feed, messages[:len(messages)-85])
	var got []questChange
	tr := tracker{dir: dir, shots: dir, store: filepath.Join(dir, "routes.json"), emit: func(k string, v any) {
		if k == "quests" {
			got = append(got, v.([]questChange)...)
		}
	}}
	tr.load()
	poll := func() {
		if err := tr.poll(time.Now().UnixMilli()); err != nil {
			t.Fatal(err)
		}
	}
	poll()
	write(feed, messages)
	poll()
	poll()
	if len(got) != 3 || got[0].Mode != "Regular" || got[0].Status != "active" || got[1].Mode != "PvpSeason" || got[1].Status != "done" || got[2].Mode != "Pve" || got[2].Status != "failed" {
		t.Fatalf("bad event attribution %+v", got)
	}
	if tr.mode != "Pve" || tr.log.active().Mode != "Pve" {
		t.Fatal("wrong session mode")
	}
}
