package main

import (
	"regexp"
	"sort"
	"strings"
	"time"
)

var errorsLog = regexp.MustCompile(`(?i)(^| )errors(?:_\d+)?\.log$`)

const stopRecord = "|errors|DebugLog:NetworkGame.GameStopped received. ExitStatus:"

// Only the explicit status of the local network game is evidence. The
// generic death screen, disconnect messages and deaths of other players
// can also occur during a successful extraction.
func (j *journal) resultLine(line string) bool {
	if !strings.Contains(line, stopRecord) {
		return false
	}
	_, record, _ := strings.Cut(line, stopRecord)
	status, _, _ := strings.Cut(strings.TrimSpace(record), " ")
	switch status {
	case "Survived", "Killed", "Runner", "MissingInAction", "Left", "Transit":
	case "RunThrough":
		status = "Runner"
	case "MIA":
		status = "MissingInAction"
	default:
		return false
	}
	stamp, _, _ := strings.Cut(strings.TrimPrefix(line, "\ufeff"), "|")
	tm, err := time.ParseInLocation("2006-01-02 15:04:05", stamp, time.Local)
	if err != nil {
		return false
	}
	at := tm.UnixMilli()
	runs := j.raids[j.sessionStart:]
	i := sort.Search(len(runs), func(i int) bool { return runs[i].Start > at }) - 1
	if i < 0 {
		return false
	}
	r := runs[i]
	// GameStopped may be logged after the first post-raid screen. A real
	// log marker outranks an OCR badge, but never another confirmed marker.
	if at-r.Start > maxRaidMS || r.Outcome != "" && r.OutcomeSource != "ocr" {
		return false
	}
	if r.End != 0 && at > r.End && (!r.OCREnd || at-r.End > ocrWindowMS) {
		return false
	}
	r.Outcome = status
	r.OutcomeSource = ""
	return true
}

func (t *tracker) readOutcomes(dir string) (bool, error) {
	files, err := logFiles(dir, errorsLog)
	if err != nil {
		return false, err
	}
	changed := false
	for _, path := range files {
		offset, err := readLines(path, t.resultOffsets[path], func(line string) {
			if t.log.resultLine(line) {
				changed = true
			}
		})
		if err != nil {
			return changed, err
		}
		t.resultOffsets[path] = offset
	}
	return changed, nil
}
