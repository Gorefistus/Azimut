package main

import (
	"context"
	"math"
	"os"
	"path/filepath"
	"testing"
	"time"
)

const example = "2026-12-29[15-01]_208.00, 3.20, -23.57_0.00000, 0.70711, 0.00000, 0.70711_15.15 (1).png"

func TestNames(t *testing.T) {
	for _, tc := range []struct {
		name  string
		angle float64
	}{
		{example, 90},
		{"2026-12-29[15-01]_208.00, 3.20, -23.57_0.00000, 0.70711, 0.00000, 0.70711 (1).png", 90},
		{"2026-12-29[15-01]_208.00, 3.20, -23.57_0.00000, 0.70711, 0.00000, 0.70711_14,94 (0).png", 90},
		{"2024-09-12_14-31-09_208.00, 3.2, -23.57_0.0, 0.0, 0.0, 1.0_.png", 0},
		{"2026-12-29[15-01]208.00, 3.20, -23.570.0, 0.0, 0.0, 1.0 (15).PNG", 0},
		{"2026-12-29[15-01]_208,00, 3,20, -23,57_0,0, -0,70711, 0,0, 0,70711.png", 270},
		{"2026-12-29[15-01]_208.00, 3.20, -23.57_0, 1, 0, 0 (0).png", 180},
	} {
		p, err := parsePosition(tc.name)
		if err != nil || p.X != 208 || p.Y != 3.2 || p.Z != -23.57 || math.Abs(p.Angle-tc.angle) > .01 {
			t.Errorf("%s: %+v %v", tc.name, p, err)
		}
	}
	for _, n := range []string{"screenshot.png", example + ".exe", "2026-12-29[15-01]_1.00, 2.00, 3.00_0, 0, 0, 0.png"} {
		if _, err := parsePosition(n); err == nil {
			t.Errorf("accepted %q", n)
		}
	}
}
func TestWatcher(t *testing.T) {
	dir := t.TempDir()
	ctx, cancel := context.WithCancel(context.Background())
	events := make(chan string, 10)
	done := make(chan bool)
	go func() {
		watch(ctx, dir, func(k string, v any) {
			if k == "status" {
				events <- v.(Status).State
			} else {
				events <- k
			}
		})
		close(done)
	}()
	defer func() { cancel(); <-done }()
	expect := func(want string) {
		t.Helper()
		select {
		case key := <-events:
			if key != want {
				t.Fatalf("expected %s got %s", want, key)
			}
		case <-time.After(4 * time.Second):
			t.Fatal("timeout", want)
		}
	}
	expect("ready")
	for _, file := range []string{"skip.jpg", "invalid.png", example} {
		if err := os.WriteFile(filepath.Join(dir, file), nil, 0600); err != nil {
			t.Fatal(err)
		}
	}
	expect("invalid")
	expect("shot")
}

func TestFirstScreenshotCreatesFolder(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "Screenshots")
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	events := make(chan string, 8)
	go func() {
		defer close(done)
		watch(ctx, dir, func(k string, v any) {
			if k == "status" {
				events <- v.(Status).State
				return
			}
			events <- k
		})
	}()
	defer func() { cancel(); <-done }()
	select {
	case state := <-events:
		if state != "missing" {
			t.Fatal(state)
		}
	case <-time.After(4 * time.Second):
		t.Fatal("missing folder not detected")
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, example), nil, 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case event := <-events:
		if event != "shot" {
			t.Fatal(event)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("first screenshot lost")
	}
}
