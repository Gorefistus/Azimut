package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"golang.org/x/sys/windows/registry"
)

func findLogs() string {
	const uninstall = `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\`
	for _, root := range []registry.Key{registry.LOCAL_MACHINE, registry.CURRENT_USER} {
		for _, id := range []string{"EscapeFromTarkov", "Steam App 3932890"} {
			for _, bits := range []uint32{registry.WOW64_64KEY, registry.WOW64_32KEY} {
				k, err := registry.OpenKey(root, uninstall+id, registry.QUERY_VALUE|bits)
				if err != nil {
					continue
				}
				path, _, err := k.GetStringValue("InstallLocation")
				k.Close()
				if err != nil || !filepath.IsAbs(path) {
					continue
				}
				for _, sub := range []string{"Logs", `build\Logs`} {
					p := filepath.Join(path, sub)
					if info, err := os.Stat(p); err == nil && info.IsDir() {
						return p
					}
				}
			}
		}
	}
	return `C:\Battlestate Games\EFT\Logs`
}

var locations = map[string]string{
	"laboratorydark": "the-lab", "infectedlab": "the-lab",
	"bigmap": "customs", "customs": "customs", "woods": "woods", "forest": "woods",
	"factory4day": "factory", "factory4night": "factory", "factoryday": "factory", "factorynight": "factory", "factory": "factory",
	"sandbox": "ground-zero", "sandboxhigh": "ground-zero", "sandboxsl": "ground-zero", "sandboxstart": "ground-zero", "groundzero": "ground-zero",
	"city": "streets-of-tarkov", "tarkovstreets": "streets-of-tarkov", "streetsoftarkov": "streets-of-tarkov",
	"shoppingmall": "interchange", "interchange": "interchange", "rezervbase": "reserve", "reserve": "reserve",
	"shoreline": "shoreline", "lighthouse": "lighthouse", "terminal": "terminal", "laboratory": "the-lab", "labs": "the-lab", "lab": "the-lab", "thelab": "the-lab",
	"labyrinth": "the-labyrinth", "thelabyrinth": "the-labyrinth", "icebreaker": "icebreaker", "icebreakerbig": "icebreaker",
}
var appFile = regexp.MustCompile(`(?i)(^| )application(?:_\d+)?\.log$`)
var profileField = regexp.MustCompile(`(?i)\bProfileId:\s*([0-9a-f]{24})\b`)
var sceneID = regexp.MustCompile(`(?i)(?:rcid:|Location:|maps/)\s*([\w-]+)`)

func location(s string) string {
	ids := sceneID.FindAllStringSubmatch(s, -1)
	for i := len(ids) - 1; i >= 0; i-- {
		id := strings.TrimSuffix(strings.ToLower(ids[i][1]), "_preset")
		if k := locations[strings.NewReplacer("_", "", "-", "").Replace(id)]; k != "" {
			return k
		}
	}
	return "unknown"
}

type Fix struct {
	Position
	At int64
}
type screenshot struct {
	Fix
	name string
}
type Raid struct {
	StartSource   string `json:",omitempty"`
	ConfirmedBy   string `json:",omitempty"`
	LoadAt        int64  `json:",omitempty"`
	EstimatedEnd  bool   `json:",omitempty"`
	Map           string
	Mode          string
	Side          string    `json:",omitempty"`
	Outcome       string    `json:",omitempty"`
	OutcomeSource string    `json:",omitempty"`
	OCREnd        bool      `json:",omitempty"`
	OCR           *OCRStats `json:",omitempty"`
	lobbySince    int64
	inputStopped  bool
	Start         int64
	End           int64
	Points        []Fix
}
type journal struct {
	badStart         bool
	endReason        string
	pending          string
	loadAt           int64
	spawnedAt        int64
	startingAt       int64
	recovered        map[int64]*Raid
	raids            []*Raid
	modes            []modeChange
	seasonSelections []int64
	mainProfile      string
	pendingSide      string
	lobbySince       int64
	settings         []raidSetting
	sessionStart     int
	profilePrepared  bool
	resultsLoaded    bool
	menuAt           int64
}

type raidSetting struct {
	at             int64
	location, side string
}

func profileID(msg string) string {
	if m := profileField.FindStringSubmatch(msg); m != nil {
		return strings.ToLower(strings.Clone(m[1]))
	}
	return ""
}

// Group settings can arrive in an earlier poll than GameStarted. Never
// use an older lobby or another map as evidence for the player's role.
func (j *journal) applySettings() {
	for _, r := range j.raids[j.sessionStart:] {
		if r.Side != "" {
			continue
		}
		for i := len(j.settings) - 1; i >= 0; i-- {
			s := j.settings[i]
			if s.at > r.Start {
				continue
			}
			if s.at >= r.lobbySince && r.Start-s.at < 15*60*1000 && s.location == r.Map && r.Map != "unknown" && j.modeAt(s.at) == r.Mode {
				r.Side = s.side
			}
			break
		}
	}
}

func (j *journal) active() *Raid {
	if len(j.raids) > 0 {
		r := j.raids[len(j.raids)-1]
		if r.End == 0 {
			return r
		}
	}
	return nil
}
func (j *journal) finish(at int64) {
	if r := j.active(); r != nil {
		r.End = at
	}
	j.pending = ""
	j.loadAt, j.spawnedAt, j.startingAt = 0, 0, 0
	j.pendingSide = ""
	j.lobbySince = at
}

// EFT reloads the profile once for results and again for the main menu.
// A single reload can log multiple preparations.
func (j *journal) trackProfileReload(key string, at int64) {
	if len(j.raids) <= j.sessionStart || j.menuAt != 0 {
		return
	}
	switch key {
	case "PrepareSelectedProfileLocally":
		j.profilePrepared = true
	case "CompleteSelectedProfile":
		if !j.profilePrepared {
			return
		}
		if j.resultsLoaded {
			j.menuAt = at
		}
		j.resultsLoaded = true
		j.profilePrepared = false
	}
}

func (j *journal) line(s string) {
	s = strings.TrimPrefix(s, "\ufeff")
	_, msg, ok := strings.Cut(s, "|application|")
	if !ok || len(s) < 19 {
		return
	}
	key, _, _ := strings.Cut(msg, ":")
	key, _, _ = strings.Cut(key, " ")
	switch key {
	case "GC", "Session", "scene", "TRACE-NetworkGameCreate", "GameSpawned", "GameStarting", "GameStarted", "PrepareSelectedProfileLocally", "CompleteSelectedProfile", "SelectProfile", "SelectedProfile", "GameStopped", "GameEnded", "GameStopping":
	default:
		return
	}
	ts, _, _ := strings.Cut(s, "|")
	tm, err := time.ParseInLocation("2006-01-02 15:04:05", ts, time.Local)
	if err != nil {
		if key == "GameStarted" {
			j.badStart = true
		}
		return
	}
	at := tm.UnixMilli()
	switch key {
	case "GC":
		// In the local logs this precedes the menu marker by several
		// seconds. Stop input conservatively without closing the route.
		if r := j.active(); r != nil && at >= r.Start && msg == "GC mode switched to Enabled" {
			r.inputStopped = true
		}
	case "Session":
		if mode, ok := strings.CutPrefix(msg, "Session mode: "); ok {
			switch mode {
			case "Regular", "Pve", "PvpSeason":
			default:
				mode = ""
			}
			if j.modeAt(at) != mode {
				if j.active() != nil {
					j.endReason = "Session"
				}
				j.finish(at)
				j.mainProfile = ""
			}
			j.modes = append(j.modes, modeChange{at, mode})
		}
	case "scene", "TRACE-NetworkGameCreate":
		if strings.TrimSpace(msg) == networkStart {
			j.startRaid(at, networkStart)
			return
		}
		if strings.HasPrefix(msg, "TRACE-NetworkGameCreate profileStatus") {
			// Compare only this client's selected and raid profiles. IDs
			// are local to the session and never enter the stored route.
			j.pendingSide = ""
			if id := profileID(msg); id != "" && j.mainProfile != "" {
				if id == j.mainProfile {
					j.pendingSide = "pmc"
				} else {
					j.pendingSide = "scav"
				}
			}
		}
		if !strings.HasPrefix(msg, "scene preset path:") && !strings.Contains(msg, "Location:") {
			return
		}
		k := location(msg)
		if r := j.active(); r != nil && r.LoadAt == at && r.Map == k {
			return
		}
		if r := j.active(); r != nil {
			r.inputStopped = true
		}
		if key == "scene" || (k != "unknown" && k != j.pending) {
			j.spawnedAt, j.startingAt = 0, 0
			j.pending = ""
		}
		if k != "unknown" || j.pending == "" {
			j.pending = k
		}
		j.loadAt = at
		// Reconnect a saved route even after its first PNG was cleaned up.
		if prev := j.recovered[at]; prev != nil && prev.Map == j.pending && prev.Start >= at {
			j.startRaid(prev.Start, prev.StartSource)
			r := j.active()
			r.ConfirmedBy, r.Side = prev.ConfirmedBy, prev.Side
		}
	case "GameSpawned":
		if j.loading(at) {
			j.spawnedAt, j.startingAt = at, 0
		}
	case "GameStarting":
		if j.loading(at) && j.spawnedAt > 0 && at >= j.spawnedAt && at-j.spawnedAt <= 90000 {
			j.startingAt = at
		}
	case "GameStarted":
		j.startRaid(at, key)
	default:
		if strings.Contains(key, "Profile") {
			j.trackProfileReload(key, at)
			if key == "CompleteSelectedProfile" && j.modeAt(at) == "PvpSeason" {
				j.seasonSelections = append(j.seasonSelections, at)
			}
			if id := profileID(msg); id != "" {
				j.mainProfile = id
			}
		}
		if j.active() != nil {
			j.endReason = key
		}
		j.finish(at)
	}
}

// Read only complete application log lines. The client can leave a line
// partially written and Windows may cache the reported length of an open log.
func readLines(path string, offset int64, consume func(string)) (int64, error) {
	f, err := os.Open(path)
	if err != nil {
		return offset, err
	}
	defer f.Close()
	end, err := f.Seek(0, io.SeekEnd)
	if err != nil {
		return offset, err
	}
	if end < offset {
		offset = 0
	}
	if end == offset {
		return offset, nil
	}
	if _, err = f.Seek(offset, io.SeekStart); err != nil {
		return offset, err
	}
	reader := bufio.NewReader(f)
	for {
		s, err := reader.ReadString('\n')
		if errors.Is(err, io.EOF) {
			return offset, nil
		}
		if err != nil {
			return offset, err
		}
		offset += int64(len(s))
		consume(strings.TrimRight(s, "\r\n"))
	}
}

func logFiles(dir string, pattern *regexp.Regexp) ([]string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var files []string
	for _, e := range entries {
		if !e.IsDir() && pattern.MatchString(e.Name()) {
			files = append(files, filepath.Join(dir, e.Name()))
		}
	}
	return files, nil
}

func sessions(root string) ([]string, error) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return nil, err
	}
	var dirs []string
	for _, e := range entries {
		if e.IsDir() && strings.HasPrefix(strings.ToLower(e.Name()), "log_") {
			dirs = append(dirs, filepath.Join(root, e.Name()))
		}
	}
	if len(dirs) == 0 {
		dirs = append(dirs, root)
	}
	return dirs, nil
}

// A selected EFT session is only valid until the game is launched again.
// Follow sibling sessions only inside the game's Logs directory.
func logsRoot(dir string) string {
	parent := filepath.Dir(dir)
	if strings.EqualFold(filepath.Base(parent), "Logs") {
		name := strings.ToLower(filepath.Base(dir))
		if strings.HasPrefix(name, "log_") {
			if _, err := time.Parse("2006.01.02_15-04-05", first19(name[4:])); err == nil {
				return parent
			}
		}
	}
	return dir
}

type tracker struct {
	diag              TrackingDiagnostics
	report            func(*TrackingDiagnostics)
	discoverLogs      func() string
	nextDiscovery     time.Time
	legacyStore       string
	ocrResults        <-chan OCRResult
	stopOCR           func()
	seasonStart       int64
	seasonOffsets     map[string]int64
	seasonCreated     int64
	autoEnabled       func() bool
	interval          func() insertInterval
	pressInsert       func(context.Context, string, int64, func() bool) insertResult
	currentSession    bool
	resultOffsets     map[string]int64
	resultError       bool
	push              map[string]*notificationReader
	mode              string
	questError        bool
	dir, shots, store string
	lastDir, lastFile string
	offset            int64
	log               journal
	history           map[int64]*Raid
	emit              func(string, any)
	state             string
	savedErr          error
	cleanup           func() string
}
type LogStatus struct{ Folder, State string }

func (t *tracker) status(s string) {
	if t.state != s {
		t.state = s
		t.emit("logs", LogStatus{t.dir, s})
	}
}

func (t *tracker) load() {
	t.history = make(map[int64]*Raid)
	// Stable versions drop OCR fields on rewrite. Import their routes but
	// never migrate or modify the stable file from this experiment.
	if t.legacyStore != "" {
		t.readArchive(t.legacyStore)
	}
	t.readArchive(t.store)
}
func (t *tracker) readArchive(path string) {
	data, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return
	}
	var past []*Raid
	if err != nil || json.Unmarshal(data, &past) != nil {
		t.savedErr = errors.New("Не удалось прочитать архив. Запись отключена, исходный файл сохранён.")
		t.emit("invalid", t.savedErr.Error())
		return
	}
	for _, r := range past {
		if r != nil && r.archivable() {
			if r.Points == nil {
				r.Points = []Fix{}
			}
			if prev := t.history[r.Start]; prev != nil {
				for _, p := range prev.Points {
					addFix(r, p)
				}
				sort.SliceStable(r.Points, func(i, j int) bool { return r.Points[i].At < r.Points[j].At })
				if prev.Outcome != "" && prev.OutcomeSource != "ocr" {
					r.Outcome = prev.Outcome
					r.OutcomeSource = ""
				}
			}
			t.history[r.Start] = r
		}
	}
}

// Send log-only raids separately so a screenshot never has to republish
// the whole session log. OCR reports can exist without a route.
func (t *tracker) publishLogRaids() {
	var untracked []*Raid
	for _, r := range t.log.raids {
		if r.End > r.Start && !r.EstimatedEnd && !r.archivable() && !r.provisional() {
			untracked = append(untracked, r)
		}
	}
	t.emit("logRaids", untracked)
}

func (t *tracker) publish() bool {
	var history []*Raid
	active := t.log.active()
	for _, r := range t.history {
		if active == nil || r.Start != active.Start {
			history = append(history, r)
		}
	}
	sort.Slice(history, func(i, j int) bool { return history[i].Start > history[j].Start })
	t.emit("history", history)
	if t.savedErr != nil {
		return false
	}
	saved := history
	if active != nil && active.archivable() {
		saved = append(saved, active)
	}
	if len(saved) == 0 {
		return false
	}
	data, err := json.Marshal(saved)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(t.store), 0700)
	}
	if err == nil {
		err = os.WriteFile(t.store+".tmp", data, 0600)
	}
	if err == nil {
		err = os.Rename(t.store+".tmp", t.store)
	}
	if err != nil {
		t.emit("invalid", "Не удалось записать историю рейдов на диск")
	}
	return err == nil
}

func addFix(r *Raid, fix Fix) bool {
	for _, existing := range r.Points {
		// The create event can precede the final timestamp by a few ms.
		if delta := existing.At - fix.At; delta > -1000 && delta < 1000 && existing.Position == fix.Position {
			return false
		}
	}
	r.Points = append(r.Points, fix)
	return true
}

// Rebuild past routes from screenshot timestamps and raid intervals, even
// if Azimut was closed. Never attribute a menu screenshot to the next raid.
func (t *tracker) restore() {
	runs := t.log.raids
	if len(runs) == 0 {
		return
	}
	for _, r := range runs {
		if prev := t.history[r.Start]; prev != nil {
			r.Points = prev.Points
			if r.Side == "" {
				r.Side = prev.Side
			}
			if r.Outcome == "" {
				r.Outcome = prev.Outcome
				r.OutcomeSource = prev.OutcomeSource
			}
			r.OCR = prev.OCR
			// A post-raid screen can precede the menu marker by minutes.
			// Restarting while the screen is visible must not reopen the raid.
			if prev.OCREnd && prev.End > r.Start && (r.End == 0 || r.EstimatedEnd || prev.End <= r.End) {
				r.End, r.OCREnd, r.EstimatedEnd = prev.End, true, false
			}
		}
	}
	t.restoreShots(runs)
}

func (t *tracker) restoreShots(runs []*Raid) {
	files, _ := os.ReadDir(t.shots)
	for _, file := range files {
		if file.IsDir() || !strings.EqualFold(filepath.Ext(file.Name()), ".png") {
			continue
		}
		info, err := file.Info()
		if err != nil {
			continue
		}
		at := info.ModTime().UnixMilli()
		i := sort.Search(len(runs), func(i int) bool { return runs[i].Start > at }) - 1
		if i < 0 {
			continue
		}
		r := runs[i]
		if r.provisional() || r.Map == "unknown" || at-r.Start > maxRaidMS || r.End != 0 && at >= r.End {
			continue
		}
		if p, err := parsePosition(file.Name()); err == nil {
			if addFix(r, Fix{p, at}) && at == t.diag.PNGAt && (t.diag.PNGResult == "noRaid" || t.diag.PNGResult == "manual" || t.diag.PNGResult == "unverified") {
				t.diag.PNGResult = "recovered"
			}
		}
	}
	for _, r := range runs {
		if r.archivable() {
			sort.SliceStable(r.Points, func(i, j int) bool { return r.Points[i].At < r.Points[j].At })
			t.history[r.Start] = r
		}
	}
}

const maxRaidMS = int64(3 * time.Hour / time.Millisecond)

func (t *tracker) poll(now int64) error {
	t.currentSession = false
	t.dir = logsRoot(t.dir)
	dirs, err := sessions(t.dir)
	if os.IsNotExist(err) && t.discoverLogs != nil && time.Now().After(t.nextDiscovery) {
		t.nextDiscovery = time.Now().Add(5 * time.Second)
		if path := t.discoverLogs(); path != t.dir {
			t.dir = path
			t.state = ""
			dirs, err = sessions(t.dir)
		}
	}
	if err != nil {
		return err
	}
	initial := t.lastFile == ""
	var recovered map[int64]*Raid
	if initial && len(t.history) > 0 {
		recovered = make(map[int64]*Raid)
		for _, r := range t.history {
			if r.LoadAt > 0 && (r.StartSource == shotStart || r.StartSource == pairedStart) {
				recovered[r.LoadAt] = r
			}
		}
	}
	previousDir, previousMenu := t.lastDir, t.log.menuAt
	previousSeason := t.seasonStart
	before := t.log.active()
	previousRuns := len(t.log.raids)
	beforeSide := ""
	if before != nil {
		beforeSide = before.Side
	}
	var changes []questChange
	questError := false
	resultsChanged, resultError := false, false
	if !initial {
		dirs = dirs[len(dirs)-1:]
	}
	for _, dir := range dirs {
		files, err := logFiles(dir, appFile)
		if err != nil {
			return err
		}
		t.currentSession = false
		for _, path := range files {
			if path < t.lastFile && dir == t.lastDir {
				continue
			}
			if dir != t.lastDir {
				if r := t.log.active(); r != nil {
					// A crash can leave a session without a closing marker.
					r.EstimatedEnd = true
					r.End = r.Start + maxRaidMS
					if tm, e := time.ParseInLocation("2006.01.02_15-04-05", first19(strings.TrimPrefix(filepath.Base(dir), "log_")), time.Local); e == nil && tm.UnixMilli() > r.Start && tm.UnixMilli() < r.End {
						r.End = tm.UnixMilli()
					}
				}
				t.log = journal{raids: t.log.raids, sessionStart: len(t.log.raids), recovered: recovered}
				t.push = make(map[string]*notificationReader)
				t.seasonOffsets = make(map[string]int64)
				t.seasonCreated = 0
				t.resultOffsets = make(map[string]int64)
				t.lastDir = dir
			}
			if path != t.lastFile {
				t.offset = 0
			}
			offset, err := readLines(path, t.offset, t.log.line)
			if err != nil {
				return err
			}
			t.lastFile = path
			t.offset = offset
			t.currentSession = true
		}
		t.log.recovered = nil
		if dir == dirs[len(dirs)-1] && t.currentSession {
			t.log.tryProvisional(now)
		}
		if dir == t.lastDir && len(t.log.modes) > 0 {
			if err := t.readSeason(dir); err != nil {
				questError = true
			}
			if err := t.readNotifications(dir, &changes); err != nil {
				questError = true
			}
			t.log.applySettings()
		}
		if dir == t.lastDir && len(t.log.raids) > t.log.sessionStart {
			changed, err := t.readOutcomes(dir)
			resultsChanged = resultsChanged || changed
			resultError = resultError || err != nil
		}
	}
	if resultError && !t.resultError {
		t.emit("invalid", "Не удалось прочитать результаты рейдов из журнала EFT")
	}
	t.resultError = resultError
	if questError && !t.questError {
		t.emit("invalid", "Не удалось прочитать уведомления о заданиях EFT")
	}
	t.questError = questError
	if mode := t.log.modeAt(now); mode != t.mode || initial && mode != "" {
		t.mode = mode
		t.emit("mode", mode)
	}
	if previousSeason < t.seasonStart {
		t.emit("seasonStart", t.seasonStart)
	}
	if t.seasonStart > 0 {
		current := changes[:0]
		for _, change := range changes {
			if change.Mode != "PvpSeason" || change.At >= t.seasonStart {
				current = append(current, change)
			}
		}
		changes = current
	}
	if len(changes) > 0 {
		t.emit("quests", changes)
	}
	if t.lastFile == "" {
		t.status("waiting")
		return nil
	}
	if r := t.log.active(); r != nil && now-r.Start > maxRaidMS {
		r.EstimatedEnd = true
		t.log.finish(r.Start + maxRaidMS)
	}
	if t.currentSession {
		t.status("ready")
	} else {
		t.status("waiting")
	}
	newRuns := len(t.log.raids) > previousRuns
	if initial {
		t.restore()
	} else if newRuns {
		// Screenshot creation can beat a buffered GameStarted line. Recover
		// only the new raids, before emitting the live route to the UI.
		t.restoreShots(t.log.raids[previousRuns:])
	}
	current := t.log.active()
	if initial || resultsChanged || before != current || newRuns {
		t.publishLogRaids()
	}
	if resultsChanged && !initial && len(t.log.raids) > 0 {
		if last := t.log.raids[len(t.log.raids)-1]; last.OCR != nil && last.Outcome != "" && last.OutcomeSource == "" {
			t.emit("ocrRaid", last)
		}
	}
	if initial || before != current {
		if current != nil {
			t.emit("raid", current)
		} else if before != nil {
			t.emit("raidEnd", before)
		}
		t.publish()
	} else if current != nil && current.Side != beforeSide {
		t.emit("raidSide", current.Side)
		t.publish()
	} else if resultsChanged || newRuns {
		t.publish()
	}
	// Results may have ended the raid via OCR before either profile reload.
	// Only stop capture here, leaving the report and selected route intact.
	if !initial && current == nil && t.stopOCR != nil &&
		(previousDir != t.lastDir || previousMenu != t.log.menuAt) {
		t.stopOCR()
	}
	return nil
}
func first19(s string) string {
	if len(s) > 19 {
		return s[:19]
	}
	return s
}

func (t *tracker) tick() {
	err := t.poll(time.Now().UnixMilli())
	if err != nil {
		t.currentSession = false
		if os.IsNotExist(err) {
			t.status("missing")
		} else {
			t.status("error")
		}
	}
	t.checkLog(err)
}

func (t *tracker) run(ctx context.Context) {
	started := time.Now()
	t.diag.Since = started.UnixMilli()
	t.load()
	t.tick()
	if t.log.active() == nil {
		t.emit("idle", nil)
	}
	if t.lastFile == "" {
		t.publishLogRaids()
		t.publish()
	}
	type event struct {
		key   string
		value any
		plan  shotCleanup
	}
	queue := make(chan event, 32)
	enqueue := func(k string, v any) {
		var plan shotCleanup
		if k == "shot" {
			plan = t.prepareCleanup(v.(screenshot))
		}
		select {
		case queue <- event{k, v, plan}:
		case <-ctx.Done():
		}
	}
	go watchFrom(ctx, t.shots, started, enqueue, func(check FolderCheck) { enqueue("folderCheck", check) })
	// Windows can hold a PNG open or block in the Recycle Bin. Keep log
	// reads independent and only enqueue files after a successful save.
	cleanup := make(chan event, 16)
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case e := <-cleanup:
				t.cleanShot(ctx, e.value.(screenshot), e.plan)
			}
		}
	}()
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	var plan insertSchedule
	var wake <-chan time.Time
	timer := time.NewTimer(time.Hour)
	timer.Stop()
	defer timer.Stop()
	watching := false
	t.emit("nextInsert", int64(0))
	for {
		if t.report != nil {
			d := t.snapshot()
			t.report(&d)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			t.tick()
		case observation, open := <-t.ocrResults:
			if !open {
				t.ocrResults = nil
				continue
			}
			// Serialise OCR with log reads, route updates and disk writes.
			t.tick()
			t.applyOCR(observation, time.Now().UnixMilli())
		case <-wake:
			// Re-read the end markers immediately before dispatch.
			t.tick()
		case e := <-queue:
			if e.key == "folderCheck" {
				t.diag.FolderCheck = e.value.(FolderCheck)
				continue
			}
			if failure, ok := e.value.(pngFailure); ok {
				t.diag.PNGAt, t.diag.PNGResult = failure.at, failure.reason
				if failure.message != "" {
					t.emit("invalid", failure.message)
				}
				continue
			}
			if e.key != "shot" {
				t.emit(e.key, e.value)
				if e.key != "status" {
					continue
				}
				watching = e.value.(Status).State == "ready"
				if watching && t.autoEnabled != nil && t.autoEnabled() {
					t.tick()
				}
				break
			}
			t.tick()
			shot := e.value.(screenshot)
			if t.handleShot(shot) && e.plan.mode != "" {
				select {
				case cleanup <- e:
				default:
					t.emit("invalid", "Точка сохранена. Очередь очистки заполнена, снимок оставлен на диске.")
				}
			}
			// A screenshot can confirm a provisional start or open a raid.
			// Reconcile the timer immediately, just as on a log update.
		}
		if plan.update(ctx, t, watching, time.Now()) {
			timer.Stop()
			wake = nil
			var deadline int64
			if !plan.next.IsZero() {
				deadline = plan.next.UnixMilli()
				timer.Reset(time.Until(plan.next))
				wake = timer.C
			}
			t.emit("nextInsert", deadline)
		}
	}
}
