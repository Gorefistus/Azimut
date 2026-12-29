package main

import (
	"context"
	"math/rand/v2"
	"path/filepath"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

type insertResult int

const (
	insertSkipped insertResult = iota
	insertSent
	insertBlocked
)

type insertSchedule struct {
	start int64
	next  time.Time
}

func insertDelay(first bool) time.Duration {
	if first {
		return time.Duration(5+rand.IntN(9)) * time.Second
	}
	return time.Duration(15+rand.IntN(21)) * time.Second
}

// The watcher owns this state. No goroutine or delayed callback can outlive
// the raid or replay missed presses after a pause.
func (s *insertSchedule) update(ctx context.Context, t *tracker, watching bool, now time.Time) bool {
	r := t.log.active()
	if ctx.Err() != nil || t.autoEnabled == nil || !t.autoEnabled() || t.pressInsert == nil ||
		!watching || !t.currentSession || t.state != "ready" || r == nil || r.Map == "" || r.Map == "unknown" ||
		r.Outcome != "" || r.inputStopped || now.UnixMilli() < r.Start || now.UnixMilli()-r.Start >= maxRaidMS {
		changed := !s.next.IsZero()
		*s = insertSchedule{}
		return changed
	}
	if s.start != r.Start {
		delay := insertDelay(true)
		first := time.UnixMilli(r.Start).Add(delay)
		if !first.After(now) {
			first = now.Add(delay)
		}
		s.start = r.Start
		s.next = first
		return true
	}
	if s.next.IsZero() || now.Before(s.next) {
		return false
	}
	if now.Sub(s.next) < 2*time.Second {
		if t.pressInsert(ctx, t.dir, r.Start, t.autoEnabled) == insertBlocked {
			s.next = time.Time{}
			t.emit("invalid", "Windows не приняла Insert. Автоснимки приостановлены до следующего рейда.")
			return true
		}
	}
	s.next = now.Add(insertDelay(false))
	return true
}

var inputDLL = windows.NewLazySystemDLL("user32.dll")
var sendInput = inputDLL.NewProc("SendInput")
var asyncKeyState = inputDLL.NewProc("GetAsyncKeyState")

// Win32 INPUT contains a union large enough for MOUSEINPUT. Keep its
// pointer alignment and size even when sending only KEYBDINPUT.
type keyboardInput struct {
	Type        uint32
	_           [unsafe.Sizeof(uintptr(0)) - 4]byte
	Key, Scan   uint16
	Flags, Time uint32
	Extra       uintptr
	_           [8]byte
}

const vkInsert = 0x2d

func insertKeys() [2]keyboardInput {
	const extended = 1
	const keyUp = 2
	return [2]keyboardInput{
		{Type: 1, Key: vkInsert, Scan: 0x52, Flags: extended},
		{Type: 1, Key: vkInsert, Scan: 0x52, Flags: extended | keyUp},
	}
}

func gameMatches(logs, exe string, created, start int64) bool {
	if !filepath.IsAbs(logs) || created <= 0 || created > start {
		return false
	}
	if strings.HasPrefix(strings.ToLower(filepath.Base(logs)), "log_") {
		logs = filepath.Dir(logs)
	}
	expected := filepath.Join(filepath.Dir(logs), "EscapeFromTarkov.exe")
	return strings.EqualFold(expected, filepath.Clean(exe))
}

func sendGameInsert(ctx context.Context, logs string, start int64, enabled func() bool) insertResult {
	window := windows.GetForegroundWindow()
	if window == 0 {
		return insertSkipped
	}
	var pid uint32
	if _, err := windows.GetWindowThreadProcessId(window, &pid); err != nil || pid == 0 {
		return insertSkipped
	}
	// Only query the executable path and process start time. Never attach,
	// read process memory, take focus, or send messages to background windows.
	proc, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return insertSkipped
	}
	defer windows.CloseHandle(proc)
	var created, exit, kernel, user windows.Filetime
	if windows.GetProcessTimes(proc, &created, &exit, &kernel, &user) != nil {
		return insertSkipped
	}
	var name [32768]uint16
	size := uint32(len(name))
	if windows.QueryFullProcessImageName(proc, 0, &name[0], &size) != nil ||
		!gameMatches(logs, windows.UTF16ToString(name[:size]), created.Nanoseconds()/int64(time.Millisecond), start) {
		return insertSkipped
	}
	if sendInput.Find() != nil || asyncKeyState.Find() != nil {
		return insertBlocked
	}
	// Avoid Shift+Insert (paste), Ctrl+Insert (copy), and other shortcuts.
	for _, key := range []uintptr{0x10, 0x11, 0x12, 0x5b, 0x5c, vkInsert} {
		state, _, _ := asyncKeyState.Call(key)
		if state&0x8000 != 0 {
			return insertSkipped
		}
	}
	keys := insertKeys()
	if ctx.Err() != nil || !enabled() || windows.GetForegroundWindow() != window {
		return insertSkipped
	}
	n, _, _ := sendInput.Call(2, uintptr(unsafe.Pointer(&keys[0])), unsafe.Sizeof(keys[0]))
	if n == 2 {
		return insertSent
	}
	if n == 1 {
		sendInput.Call(1, uintptr(unsafe.Pointer(&keys[1])), unsafe.Sizeof(keys[1]))
	}
	return insertBlocked
}
