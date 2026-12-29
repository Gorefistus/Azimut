package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestRaidSide(t *testing.T) {
	const mainID, otherID = "111111111111111111111111", "222222222222222222222222"
	var j journal
	timepoint := time.Now().Add(-time.Hour)
	log := func(msg string) {
		timepoint = timepoint.Add(time.Second)
		j.line(strings.TrimSpace(logLine(timepoint, msg)))
	}
	log("Session mode: PvpSeason")
	for _, test := range []struct{ id, want string }{{otherID, "scav"}, {mainID, "pmc"}, {"", ""}} {
		log("CompleteSelectedProfile ProfileId:" + mainID)
		log("scene preset path:maps/customs_preset.bundle rcid:bigmap.scenespreset.asset")
		if test.id != "" {
			log("TRACE-NetworkGameCreate profileStatus: 'Profileid: " + test.id + ", Status: Busy, Location: bigmap, RaidMode: Online'")
		}
		log("GameStarted:")
		if j.active().Side != test.want {
			t.Fatal("wrong role", j.active().Side)
		}
		log("PrepareSelectedProfileLocally ProfileId:" + mainID)
	}
	log("Session mode: Pve")
	log("TRACE-NetworkGameCreate profileStatus: 'Profileid: " + otherID + ", Location: bigmap'")
	log("GameStarted:")
	if j.active().Side != "" {
		t.Fatal("compared across modes")
	}
	data, _ := json.Marshal(j.raids)
	if strings.Contains(string(data), mainID) || strings.Contains(string(data), otherID) {
		t.Fatal("profile identity stored in archive")
	}
}
func TestLobbyRole(t *testing.T) {
	var j journal
	var n notificationReader
	var changes []questChange
	now := time.Now().Add(-time.Hour)
	log := func(dt time.Duration, msg string) { j.line(strings.TrimSpace(logLine(now.Add(dt), msg))) }
	log(0, "Session mode: PvpSeason")
	n.line(now.Add(time.Second).Format("2006-01-02 15:04:05.000")+"|1.4|Info|push-notifications|Got notification | GroupMatchRaidSettings", &j, &changes)
	n.line(`{"type":"groupMatchRaidSettings","raidSettings":{"side":"Savage","location":"bigmap"}}`, &j, &changes)
	log(3*time.Second, "scene preset path:maps/customs_preset.bundle")
	log(4*time.Second, "GameStarted:")
	j.applySettings()
	if j.active().Side != "scav" || len(changes) != 0 {
		t.Fatal("missing group setting")
	}
	log(time.Minute, "CompleteSelectedProfile")
	log(2*time.Minute, "scene preset path:maps/customs_preset.bundle")
	log(3*time.Minute, "GameStarted:")
	j.applySettings()
	if j.active().Side != "" {
		t.Fatal("reused old lobby")
	}
}
