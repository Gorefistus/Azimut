package main

import (
	"reflect"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Safety limit if the game stops writing logs before the main menu.
const ocrWindowMS = int64(10 * time.Minute / time.Millisecond)

type OCRKill struct {
	Number  int    `json:"number"`
	Faction string `json:"faction"`
	Weapon  string `json:"weapon,omitempty"`
}

// Missing counters differ from an explicit zero on the results screen.
type OCRCombat struct {
	PMC       *int `json:"pmc,omitempty"`
	Scav      *int `json:"scav,omitempty"`
	Boss      *int `json:"boss,omitempty"`
	Hits      *int `json:"hits,omitempty"`
	FatalHits *int `json:"fatalHits,omitempty"`
	Headshots *int `json:"headshots,omitempty"`
}

// Only structured post-raid data crosses the bridge. No frames, names or
// raw lines are stored in the user's archive.
type OCRResult struct {
	Start         int64      `json:"start"`
	ObservedAt    int64      `json:"observedAt"`
	Type          string     `json:"type"`
	Outcome       string     `json:"outcome"`
	Time          string     `json:"time"`
	XP            *int       `json:"xp"`
	Entries       []OCRKill  `json:"entries"`
	Recognized    *OCRCombat `json:"recognized"`
	Incomplete    bool       `json:"incomplete"`
	Combat        *OCRCombat `json:"combat"`
	AmmoUsed      *int       `json:"ammoUsed"`
	BodyPartsLost *int       `json:"bodyPartsLost"`
	Standing      *float64   `json:"standing"`
	LeastDamaged  string     `json:"leastDamaged"`
}

type OCRStats struct {
	OCRCombat
	Outcome       string     `json:"outcome,omitempty"`
	Time          string     `json:"time,omitempty"`
	XP            *int       `json:"xp,omitempty"`
	Entries       []OCRKill  `json:"entries,omitempty"`
	NoKills       bool       `json:"noKills,omitempty"`
	Incomplete    bool       `json:"incomplete,omitempty"`
	Combat        *OCRCombat `json:"combat,omitempty"`
	AmmoUsed      *int       `json:"ammoUsed,omitempty"`
	BodyPartsLost *int       `json:"bodyPartsLost,omitempty"`
	Standing      *float64   `json:"standing,omitempty"`
	LeastDamaged  string     `json:"leastDamaged,omitempty"`
}

func (r *Raid) archivable() bool {
	return len(r.Points) > 0 || r.OCR != nil
}

func readCount(dst **int, n *int, max int) {
	if *dst == nil && n != nil && *n >= 0 && *n <= max {
		*dst = n
	}
}

func (s *OCRStats) mergeStatistics(frame OCRResult) {
	readCount(&s.AmmoUsed, frame.AmmoUsed, 99999)
	readCount(&s.BodyPartsLost, frame.BodyPartsLost, 999)
	if frame.Standing != nil && s.Standing == nil && *frame.Standing >= -100 && *frame.Standing <= 100 {
		s.Standing = frame.Standing
	}
	if s.LeastDamaged == "" {
		switch strings.ToLower(frame.LeastDamaged) {
		case "head", "thorax", "stomach", "left arm", "right arm", "left leg", "right leg", "голова", "грудь", "живот":
			s.LeastDamaged = frame.LeastDamaged
		}
	}
	if c := frame.Combat; c != nil {
		var official OCRCombat
		if s.Combat != nil {
			official = *s.Combat
		}
		readCount(&official.PMC, c.PMC, 999)
		readCount(&official.Scav, c.Scav, 999)
		readCount(&official.Boss, c.Boss, 999)
		readCount(&official.Hits, c.Hits, 99999)
		readCount(&official.FatalHits, c.FatalHits, 999)
		readCount(&official.Headshots, c.Headshots, 999)
		if official != (OCRCombat{}) {
			s.Combat = &official
		}
	}
}

func (s *OCRStats) mergeKills(frame OCRResult) {
	// An explicit "No kills" is different from a table with no legible rows.
	c := frame.Recognized
	if len(frame.Entries) == 0 && !frame.Incomplete && c != nil &&
		c.PMC != nil && c.Scav != nil && c.Boss != nil && *c.PMC == 0 && *c.Scav == 0 && *c.Boss == 0 {
		s.NoKills = true
		s.Entries = nil
	}
	if s.NoKills || len(frame.Entries) == 0 || len(frame.Entries) > 999 {
		return
	}

	// Rows overlap when the player scrolls. Their table number is stable
	// across frames even when the name or distance is misread.
	entries := append([]OCRKill(nil), s.Entries...)
	for _, k := range frame.Entries {
		if k.Number < 1 || k.Number > 999 {
			continue
		}
		switch k.Faction {
		case "USEC", "BEAR", "SCAV", "BOSS":
		default:
			continue
		}
		k.Weapon = strings.TrimSpace(k.Weapon)
		if utf8.RuneCountInString(k.Weapon) > 64 || strings.IndexFunc(k.Weapon, unicode.IsControl) >= 0 {
			k.Weapon = ""
		}
		i := sort.Search(len(entries), func(i int) bool { return entries[i].Number >= k.Number })
		if i < len(entries) && entries[i].Number == k.Number {
			if entries[i].Faction == k.Faction && entries[i].Weapon == "" {
				entries[i].Weapon = k.Weapon
			}
			continue
		}
		entries = append(entries, OCRKill{})
		copy(entries[i+1:], entries[i:])
		entries[i] = k
	}
	s.Entries = entries
}

func (s *OCRStats) totals() {
	// Statistics are per-raid totals. The table only supplies missing
	// counters, never a number to add to a previously seen total.
	s.OCRCombat = OCRCombat{}
	if s.Combat != nil {
		s.OCRCombat = *s.Combat
	}
	s.Incomplete = false
	if !s.NoKills && len(s.Entries) == 0 {
		return
	}
	pmc, scav, boss := 0, 0, 0
	for i, k := range s.Entries {
		if k.Number != i+1 {
			s.Incomplete = true
		}
		switch k.Faction {
		case "SCAV":
			scav++
		case "BOSS":
			boss++
		case "USEC", "BEAR":
			pmc++
		}
	}
	fill := func(total *int, visible int) *int {
		if total == nil {
			return &visible
		}
		if *total != visible {
			s.Incomplete = true
		}
		return total
	}
	s.PMC = fill(s.PMC, pmc)
	s.Scav = fill(s.Scav, scav)
	s.Boss = fill(s.Boss, boss)
}

func (t *tracker) applyOCR(frame OCRResult, now int64) {
	j := &t.log
	if !t.currentSession || t.state != "ready" || len(j.raids) <= j.sessionStart ||
		frame.Start <= 0 || frame.ObservedAt <= frame.Start || frame.ObservedAt > now || now-frame.ObservedAt > 15000 {
		return
	}
	r := j.raids[len(j.raids)-1]
	if r.Start != frame.Start || r.EstimatedEnd || j.pending != "" ||
		j.menuAt != 0 && frame.ObservedAt >= j.menuAt ||
		r.End != 0 && frame.ObservedAt-r.End > ocrWindowMS ||
		r.End == 0 && frame.ObservedAt-r.Start > maxRaidMS ||
		r.Mode != "" && t.mode != "" && r.Mode != t.mode {
		return
	}

	var previous OCRStats
	if r.OCR != nil {
		previous = *r.OCR
	}
	s := previous
	switch frame.Type {
	case "summary":
		switch frame.Outcome {
		case "Survived", "Killed", "Runner", "MissingInAction", "Left", "Transit":
			if s.Outcome == "" {
				s.Outcome = frame.Outcome
			}
		}
		if r.End == 0 && s.Outcome == "" {
			return
		}
		if tm, err := time.Parse("15:04:05", frame.Time); err == nil && tm.Hour() <= 3 && s.Time == "" {
			s.Time = frame.Time
		}
		readCount(&s.XP, frame.XP, 9999999)
	case "kills":
		s.mergeKills(frame)
	case "statistics":
		s.mergeStatistics(frame)
		if r.End == 0 && s.Combat == nil && s.AmmoUsed == nil && s.BodyPartsLost == nil {
			return
		}
	default:
		return
	}
	s.totals()
	if reflect.DeepEqual(s, previous) {
		return
	}
	if r.Outcome == "" && s.Outcome != "" {
		r.Outcome = s.Outcome
		r.OutcomeSource = "ocr"
	}
	wasLogOnly := r.End != 0 && !r.archivable()
	r.OCR = &s
	if r.Points == nil {
		r.Points = []Fix{}
	}
	t.history[r.Start] = r
	if r.End == 0 {
		r.OCREnd = true
		j.finish(frame.ObservedAt)
		t.emit("raidEnd", r)
	}
	t.emit("ocrRaid", r)
	if wasLogOnly {
		t.publishLogRaids()
	}
	t.publish()
}
