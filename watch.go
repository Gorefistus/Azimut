package main

import (
	"context"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/fsnotify/fsnotify"
)

// fsnotify gives immediate feedback. Reconcile recently written files even
// when Windows silently drops events or cannot subscribe to this folder.
type shotFeed struct {
	dir    string
	since  time.Time
	seen   map[string]time.Time
	emit   func(string, any)
	latest int64
}

func (f *shotFeed) record(name string, at time.Time, notifyInvalid bool) {
	if at.Before(f.since) {
		if notifyInvalid {
			f.emit("invalid", pngFailure{at: at.UnixMilli(), reason: "oldFile"})
		}
		return
	}
	key := strings.ToLower(name)
	if last, ok := f.seen[key]; ok && at.Sub(last) < time.Second {
		return
	}
	f.seen[key] = at
	p, err := parsePosition(name)
	if err != nil {
		failure := pngFailure{at: at.UnixMilli(), reason: "filename"}
		if filenameRE.MatchString(name) || joinedRE.MatchString(name) {
			failure.reason = "coordinates"
		}
		if notifyInvalid {
			failure.message = err.Error()
		}
		f.emit("invalid", failure)
		return
	}
	f.emit("shot", screenshot{Fix{p, at.UnixMilli()}, name})
}

func (f *shotFeed) scan() error {
	started := time.Now()
	dir, err := os.Open(f.dir)
	if err != nil {
		return err
	}
	defer dir.Close()
	// Use the timestamps Windows supplies during enumeration. Avoid opening
	// each image and sorting the whole directory on every poll.
	files, err := dir.Readdir(-1)
	if err != nil {
		return err
	}
	recent := files[:0]
	f.latest = 0
	for _, file := range files {
		if file.IsDir() || !strings.EqualFold(filepath.Ext(file.Name()), ".png") {
			continue
		}
		f.latest = max(f.latest, file.ModTime().UnixMilli())
		if !file.ModTime().Before(f.since) {
			recent = append(recent, file)
		}
	}
	sort.Slice(recent, func(i, j int) bool {
		if recent[i].ModTime().Equal(recent[j].ModTime()) {
			return recent[i].Name() < recent[j].Name()
		}
		return recent[i].ModTime().Before(recent[j].ModTime())
	})
	for _, file := range recent {
		f.record(file.Name(), file.ModTime(), false)
	}
	// Overlap consecutive scans to cover concurrent writes. Never move the
	// lower bound back before the watcher started or advance it on failure.
	if cutoff := started.Add(-4 * time.Second); cutoff.After(f.since) {
		f.since = cutoff
		for name, at := range f.seen {
			if at.Before(cutoff) {
				delete(f.seen, name)
			}
		}
	}
	return nil
}

func watch(ctx context.Context, dir string, emit func(string, any)) {
	watchFrom(ctx, dir, time.Now(), emit, nil)
}

func watchFrom(ctx context.Context, dir string, since time.Time, emit func(string, any), report func(FolderCheck)) {
	f := shotFeed{dir: dir, since: since, seen: make(map[string]time.Time), emit: emit}
	var w *fsnotify.Watcher
	var events <-chan fsnotify.Event
	var failures <-chan error
	var subscribed os.FileInfo
	disconnect := func() {
		if w != nil {
			w.Close()
		}
		w, events, failures, subscribed = nil, nil, nil, nil
	}
	defer disconnect()
	last := ""
	status := func(state string) {
		if state != last {
			emit("status", Status{dir, state})
			last = state
		}
	}
	refresh := func() {
		info, err := os.Stat(dir)
		if subscribed != nil && (err != nil || !os.SameFile(info, subscribed)) {
			disconnect()
		}
		if err == nil && w == nil {
			if watcher, e := fsnotify.NewWatcher(); e == nil {
				if watcher.Add(dir) == nil {
					w, events, failures, subscribed = watcher, watcher.Events, watcher.Errors, info
				} else {
					watcher.Close()
				}
			}
		}
		if err == nil {
			err = f.scan()
		}
		if report != nil {
			report(FolderCheck{FolderState: fileState(err), Scanned: time.Now().UnixMilli(), LatestFile: f.latest, Watching: w != nil})
		}
		switch {
		case err == nil:
			status("ready")
		case os.IsNotExist(err):
			status("missing")
		default:
			status("error")
		}
	}
	refresh()
	check := time.NewTicker(2 * time.Second)
	defer check.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-check.C:
			refresh()
		case <-failures:
			disconnect()
		case event, ok := <-events:
			if !ok {
				disconnect()
				continue
			}
			if !(event.Has(fsnotify.Create) || event.Has(fsnotify.Write)) || !strings.EqualFold(filepath.Ext(event.Name), ".png") {
				continue
			}
			info, err := os.Stat(event.Name)
			if err == nil && !info.IsDir() {
				f.record(filepath.Base(event.Name), info.ModTime(), true)
			} else if err != nil && !os.IsNotExist(err) {
				emit("invalid", pngFailure{at: time.Now().UnixMilli(), reason: "unreadable"})
			}
		}
	}
}
