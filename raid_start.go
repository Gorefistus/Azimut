package main

import (
	_ "embed"
	"encoding/json"
	"time"
)

const (
	networkStart = "TRACE-NetworkGameCreate 6"
	pairedStart  = "GameSpawned + GameStarting"
	shotStart    = "EFT PNG"
	loadWindowMS = int64(20 * time.Minute / time.Millisecond)
	// GameStarting can precede GameStarted by over 20 seconds. Give
	// the definitive log markers priority before opening a provisional map.
	startGraceMS = int64(25 * time.Second / time.Millisecond)
)

func (j *journal) loading(at int64) bool {
	return j.pending != "" && j.pending != "unknown" && j.loadAt > 0 &&
		at >= j.loadAt && at-j.loadAt <= loadWindowMS
}

func (r *Raid) provisional() bool {
	return r.StartSource == pairedStart && r.ConfirmedBy == ""
}

func (j *journal) tryProvisional(now int64) {
	if j.startingAt > 0 && now-j.startingAt >= startGraceMS && j.loading(now) {
		j.startRaid(j.startingAt, pairedStart)
	}
}

func (j *journal) startRaid(at int64, source string) {
	j.badStart = false
	// Start is also the route, OCR and manual outcome key. Never change it
	// or fire another raid event when a delayed marker confirms this run.
	if r := j.active(); r != nil && j.pending == "" {
		if r.provisional() && at >= r.Start {
			r.ConfirmedBy = source
		}
		return
	}
	if source == networkStart && j.pending == "" {
		return
	}
	mapID := j.pending
	if mapID == "" {
		mapID = "unknown"
	}
	r := &Raid{Map: mapID, Start: at, StartSource: source, Mode: j.modeAt(at), Side: j.pendingSide, lobbySince: j.lobbySince}
	if source == shotStart || source == pairedStart {
		r.LoadAt = j.loadAt
	}
	j.finish(at)
	j.endReason = ""
	j.profilePrepared, j.resultsLoaded, j.menuAt = false, false, 0
	j.raids = append(j.raids, r)
}

// Use the same bounds and margins as fits() in src/geo.mjs.
//
//go:embed src/locations.json
var locationData []byte

var raidMaps = func() map[string]struct{ Bounds [2][2]float64 } {
	var maps map[string]struct{ Bounds [2][2]float64 }
	if err := json.Unmarshal(locationData, &maps); err != nil {
		panic(err)
	}
	return maps
}()

func fitsRaidMap(p Position, id string) bool {
	m, ok := raidMaps[id]
	south := 5.0
	if id == "customs" {
		south = 33
	}
	b := m.Bounds
	return ok && (p.X != 0 || p.Y != 0 || p.Z != 0) &&
		p.X >= b[0][1]-5 && p.X <= b[1][1]+5 && p.Z >= b[0][0]-south && p.Z <= b[1][0]+5
}

// Only the live watcher may start a raid from a PNG. Do not infer a new
// raid when scanning the folder to reconstruct saved routes.
func (t *tracker) startFromShot(s screenshot) bool {
	j := &t.log
	r := j.active()
	if !t.currentSession || t.state != "ready" || s.At < t.diag.Since ||
		time.Since(time.UnixMilli(s.At)).Abs() > 30*time.Second || !freshShot(s) {
		t.diag.PNGResult = "unverified"
		return false
	}
	id := j.pending
	if r != nil && r.provisional() && id == "" {
		if s.At < r.Start {
			t.diag.PNGResult = "before"
			return false
		}
		if r.inputStopped || s.At-r.LoadAt > loadWindowMS {
			t.diag.PNGResult = "noRaid"
			return false
		}
		id = r.Map
	} else if !j.loading(s.At) {
		t.diag.PNGResult = "noRaid"
		return false
	}
	if !fitsRaidMap(s.Position, id) {
		t.diag.PNGResult = "outside"
		return false
	}
	if j.pending != "" {
		if j.startingAt > 0 && j.startingAt <= s.At {
			j.startRaid(j.startingAt, pairedStart)
		} else {
			j.startRaid(s.At, shotStart)
		}
		j.applySettings()
		if j.active().provisional() {
			j.active().ConfirmedBy = shotStart
		}
		t.emit("raid", j.active())
	} else {
		r.ConfirmedBy = shotStart
	}
	return true
}
