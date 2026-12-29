package main

import (
	"encoding/json"
	"regexp"
	"strings"
	"time"
)

type modeChange struct {
	at   int64
	mode string
}

func (j *journal) modeAt(at int64) string {
	for i := len(j.modes) - 1; i >= 0; i-- {
		if j.modes[i].at <= at {
			return j.modes[i].mode
		}
	}
	return ""
}

type questChange struct {
	Mode, ID, Status string
	At               int64
}

var notificationFile = regexp.MustCompile(`(?i)(^| )push-notifications(?:_\d+)?\.log$`)
var questKey = regexp.MustCompile(`^[a-f0-9]{24}$`)
var backendFile = regexp.MustCompile(`(?i)(^| )backend(?:_\d+)?\.log$`)

// Season names and profile IDs can repeat. Match a create response with
// the subsequent local profile selection in the same seasonal session.
func (t *tracker) readSeason(dir string) error {
	if len(t.log.seasonSelections) == 0 {
		return nil
	}
	files, err := logFiles(dir, backendFile)
	if err != nil {
		return err
	}
	for _, path := range files {
		offset, err := readLines(path, t.seasonOffsets[path], func(line string) {
			if !strings.Contains(line, "/client/game/profile/create,") || !strings.Contains(line, "|backend|<--- Response HTTPS,") {
				return
			}
			ts, _, _ := strings.Cut(strings.TrimPrefix(line, "\ufeff"), "|")
			tm, err := time.ParseInLocation("2006-01-02 15:04:05", ts, time.Local)
			at := tm.UnixMilli()
			if err == nil && at > t.seasonCreated && t.log.modeAt(at) == "PvpSeason" {
				t.seasonCreated = at
			}
		})
		if err != nil {
			return err
		}
		t.seasonOffsets[path] = offset
	}
	if t.seasonCreated > t.seasonStart {
		for _, at := range t.log.seasonSelections {
			if at >= t.seasonCreated && at-t.seasonCreated <= 120000 {
				t.seasonStart = t.seasonCreated
				break
			}
		}
	}
	return nil
}

type notificationReader struct {
	offset, at int64
	body       strings.Builder
}

// Extract only quest events and lobby settings. Ignore group members'
// profiles, chat contents, rewards and unrelated notifications.
func (n *notificationReader) line(s string, j *journal, changes *[]questChange) {
	s = strings.TrimPrefix(s, "\ufeff")
	if _, msg, header := strings.Cut(s, "|push-notifications|"); header {
		n.at = 0
		n.body.Reset()
		name := "ChatMessageReceived"
		if strings.HasPrefix(msg, "Got notification | GroupMatchRaidSettings") {
			name = "GroupMatchRaidSettings"
		}
		if !strings.HasPrefix(msg, "Got notification | "+name) {
			return
		}
		ts, _, _ := strings.Cut(s, "|")
		tm, err := time.ParseInLocation("2006-01-02 15:04:05", ts, time.Local)
		if err != nil {
			return
		}
		n.at = tm.UnixMilli()
		_, s, _ = strings.Cut(msg, name)
		s = strings.TrimSpace(s)
	}
	if n.at == 0 || s == "" {
		return
	}
	if n.body.Len()+len(s) > 1024*1024 {
		n.at = 0
		n.body.Reset()
		return
	}
	n.body.WriteString(s)
	n.body.WriteByte('\n')
	// EFT indents nested sections. Decode only once per outer object.
	if !strings.HasPrefix(s, "}") && !(strings.HasPrefix(s, "{") && strings.HasSuffix(strings.TrimSpace(s), "}")) {
		return
	}
	var event struct {
		Type         string
		RaidSettings struct{ Location, Side string }
		Message      struct {
			Type       int
			TemplateID string
		}
	}
	if json.Unmarshal([]byte(n.body.String()), &event) != nil {
		return
	}
	at := n.at
	n.at = 0
	n.body.Reset()
	mode := j.modeAt(at)
	if mode != "" && event.Type == "groupMatchRaidSettings" {
		role := map[string]string{"Savage": "scav", "Pmc": "pmc"}[event.RaidSettings.Side]
		j.settings = append(j.settings, raidSetting{at, location("Location: " + event.RaidSettings.Location), role})
		return
	}
	if mode == "" || event.Type != "new_message" {
		return
	}
	fields := strings.Fields(event.Message.TemplateID)
	if len(fields) < 2 || !questKey.MatchString(fields[0]) {
		return
	}
	var status string
	switch {
	case event.Message.Type == 10 && fields[1] == "description":
		status = "active"
	case event.Message.Type == 12 && fields[1] == "successMessageText":
		status = "done"
	case event.Message.Type == 11 && fields[1] == "failMessageText":
		status = "failed"
	default:
		return
	}
	*changes = append(*changes, questChange{mode, fields[0], status, at})
}

func (t *tracker) readNotifications(dir string, changes *[]questChange) error {
	files, err := logFiles(dir, notificationFile)
	if err != nil {
		return err
	}
	for _, path := range files {
		n := t.push[path]
		if n == nil {
			n = &notificationReader{}
			t.push[path] = n
		}
		n.offset, err = readLines(path, n.offset, func(s string) { n.line(s, &t.log, changes) })
		if err != nil {
			return err
		}
	}
	return nil
}
