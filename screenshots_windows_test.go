package main

import (
	"bytes"
	"context"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func TestShotBinding(t *testing.T) {
	for _, test := range []struct {
		variants      string
		keys          []string
		preferred     string
		print, insert bool
	}{
		{`[{"keyCode":["SysReq"]},{"keyCode":["Insert"]}]`, []string{"Print Screen", "Insert"}, "Insert", true, true},
		{`[{"keyCode":["Print"]},{"keyCode":[]}]`, []string{"Print Screen"}, "Print Screen", true, false},
		{`[{"keyCode":["LeftControl","Insert"]},{"keyCode":["F9"]}]`, []string{"Left Ctrl + Insert", "F9"}, "Left Ctrl + Insert", false, false},
		{`[{"keyCode":["F11"]},{"keyCode":["F11"]}]`, []string{"F11"}, "F11", false, false},
		{`[{"keyCode":[]},{"keyCode":["None"]}]`, nil, "", false, false},
	} {
		data := []byte("\xef\xbb\xbf" + `{"keyBindings":[{"keyName":"Sprint","variants":[{"keyCode":["Insert"]}]},{"keyName":"MakeScreenshot","variants":` + test.variants + `}]}`)
		got := parseShotBinding(data)
		if !got.Known || !slices.Equal(got.Keys, test.keys) || got.Preferred != test.preferred || got.PrintScreen != test.print || got.Insert != test.insert {
			t.Errorf("%+v => %+v", test, got)
		}
	}
	for _, raw := range []string{"", "{", "{}", `{"keyBindings":[{"keyName":"Sprint"}]}`} {
		if parseShotBinding([]byte(raw)).Known {
			t.Error("unexpected binding", raw)
		}
	}
}

func TestAutoInsertFollowsBinding(t *testing.T) {
	dir := t.TempDir()
	app := App{config: filepath.Join(dir, "folder.txt"), controls: filepath.Join(dir, "Control.ini")}
	if app.SetAutoInsert(true) == nil {
		t.Fatal("enabled without binding")
	}
	for _, key := range []string{"Insert", "SysReq", "F10", "Insert"} {
		data := []byte(`{"keyBindings":[{"keyName":"MakeScreenshot","variants":[{"keyCode":["` + key + `"]}]}]}`)
		if err := os.WriteFile(app.controls, data, 0600); err != nil {
			t.Fatal(err)
		}
		if key == "Insert" && !app.autoInsert.Load() {
			if err := app.SetAutoInsert(true); err != nil {
				t.Fatal(err)
			}
		}
		if app.canAutoInsert() != (key == "Insert") {
			t.Fatal(key)
		}
	}
}

func testScreenshot(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 1, 1))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestPermanentCleanup(t *testing.T) {
	for _, scenario := range []string{"new", "disabled", "modeChanged", "replaced", "cancelled", "truncated", "old", "notPNG"} {
		t.Run(scenario, func(t *testing.T) {
			t.Parallel()
			dir := t.TempDir()
			now := time.Now()
			pos, _ := parsePosition(example)
			name := now.Format("2006-01-02[15-04]") + example[17:]
			shot := screenshot{Fix{pos, now.UnixMilli()}, name}
			file := filepath.Join(dir, name)
			data := testScreenshot(t)
			mode := deleteShots
			if scenario == "old" {
				shot.At = now.Add(-time.Hour).UnixMilli()
			}
			if scenario == "truncated" {
				data = data[:len(data)-8]
			}
			if scenario == "notPNG" {
				data[0] = 0
			}
			if scenario == "disabled" {
				mode = keepShots
			}
			if err := os.WriteFile(file, data, 0600); err != nil {
				t.Fatal(err)
			}
			tr := tracker{shots: dir, cleanup: func() string { return mode }, emit: func(k string, v any) {
				if scenario != "notPNG" && scenario != "truncated" {
					t.Error(k, v)
				}
			}}
			plan := tr.prepareCleanup(shot)
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			switch scenario {
			case "modeChanged":
				mode = recycleShots
			case "cancelled":
				cancel()
			case "replaced":
				if err := os.Rename(file, file+".original"); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(file, data, 0600); err != nil {
					t.Fatal(err)
				}
			}
			tr.cleanShot(ctx, shot, plan)
			got, err := os.ReadFile(file)
			if scenario == "new" {
				if !os.IsNotExist(err) {
					t.Fatal("new PNG was not removed", err)
				}
			} else if err != nil || !bytes.Equal(data, got) {
				t.Fatal("file should be untouched", err)
			}
		})
	}
}
