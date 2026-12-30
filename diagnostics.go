package main

import (
	"os"
	"path/filepath"
	"time"
)

// Snapshots contain no PNG filenames, log lines or player identifiers.
// Only the tracker goroutine builds them. The UI polls while the section is open.
type TrackingDiagnostics struct {
	Checked, Since           int64
	LogState, LogFile        string
	LogModified              int64
	Start, End               int64
	StartSource, ConfirmedBy string
	StartingAt               int64
	LoadExpired              bool
	Map, EndReason, Pending  string
	BadStart                 bool
	FolderCheck
	PNGAt     int64
	PNGResult string
	LastPoint int64
}

type FolderCheck struct {
	FolderState         string
	Scanned, LatestFile int64
	Watching            bool
}

type pngFailure struct {
	at      int64
	reason  string
	message string
}

func (a *App) Diagnostics() TrackingDiagnostics {
	if d := a.diagnostics.Load(); d != nil {
		return *d
	}
	return TrackingDiagnostics{}
}

func fileState(err error) string {
	switch {
	case err == nil:
		return "ready"
	case os.IsNotExist(err):
		return "missing"
	case os.IsPermission(err):
		return "denied"
	default:
		return "error"
	}
}

func (t *tracker) snapshot() TrackingDiagnostics {
	d := t.diag
	if !t.currentSession || d.LogState != "ready" {
		return d
	}
	j := &t.log
	d.BadStart = j.badStart
	d.Pending = j.pending
	d.StartingAt = j.startingAt
	d.LoadExpired = j.loadAt > 0 && d.Checked-j.loadAt > loadWindowMS
	if len(j.raids) > j.sessionStart {
		r := j.raids[len(j.raids)-1]
		d.Start, d.End, d.Map = r.Start, r.End, r.Map
		d.StartSource, d.ConfirmedBy = r.StartSource, r.ConfirmedBy
		if r.provisional() && r.End == 0 && d.Pending == "" {
			d.LoadExpired = d.Checked-r.LoadAt > loadWindowMS
		}
		if r.End != 0 {
			switch {
			case r.EstimatedEnd:
				d.EndReason = "timeout"
			case r.OCREnd:
				d.EndReason = "ocr"
			default:
				d.EndReason = j.endReason
			}
		}
		if n := len(r.Points); n > 0 {
			d.LastPoint = r.Points[n-1].At
		}
	}
	return d
}

func (t *tracker) checkLog(err error) {
	t.diag.Checked = time.Now().UnixMilli()
	t.diag.LogState = t.state
	if err != nil {
		t.diag.LogState = fileState(err)
	}
	if !t.currentSession {
		t.diag.LogFile = ""
		t.diag.LogModified = 0
		return
	}
	t.diag.LogFile = filepath.Base(t.lastFile)
	if stat, err := os.Stat(t.lastFile); err == nil {
		t.diag.LogModified = stat.ModTime().UnixMilli()
	} else {
		t.diag.LogModified = 0
	}
}

func (t *tracker) handleShot(shot screenshot) bool {
	fix := shot.Fix
	t.diag.PNGAt = fix.At
	saved := false
	if r := t.log.active(); t.state == "ready" && (t.log.pending != "" || r != nil && r.provisional()) {
		if !t.startFromShot(shot) {
			return false
		}
	}
	if r := t.log.active(); r != nil {
		switch {
		case fix.At < r.Start:
			t.diag.PNGResult = "before"
			return false
		case r.Map == "unknown":
			t.diag.PNGResult = "unknown"
			t.emit("invalid", "Неизвестная локация в логе EFT")
			return false
		case !addFix(r, fix):
			t.diag.PNGResult = "duplicate"
			return false
		}
		t.history[r.Start] = r
		saved = t.publish()
		if saved {
			t.diag.PNGResult = "saved"
		} else {
			t.diag.PNGResult = "unsaved"
		}
	} else if t.state == "ready" {
		t.diag.PNGResult = "noRaid"
		return false
	} else {
		t.diag.PNGResult = "manual"
	}
	t.emit("shot", fix)
	return saved
}
