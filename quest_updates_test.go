package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func testCatalogApp(t *testing.T) *App {
	t.Helper()
	return &App{config: filepath.Join(t.TempDir(), "folder.txt"), ctx: t.Context()}
}

func catalogResponse(status int, content string) *http.Response {
	return &http.Response{
		StatusCode: status,
		Header:     http.Header{"Etag": {`"v1"`}},
		Body:       io.NopCloser(strings.NewReader(content)),
	}
}

func catalogFixture(mode string) *http.Client {
	return &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) {
		base := "https://json.tarkov.dev/" + mode + "/"
		if req.Method != "GET" || req.Body != nil || req.Header.Get("User-Agent") != "Azimut/"+currentVersion {
			return nil, errors.New("unexpected request")
		}
		switch req.URL.String() {
		case base + "tasks":
			return catalogResponse(200, `{"data":{"tasks":{"657315ddab5a49b71f098853":{"id":"657315ddab5a49b71f098853","name":"title","objectives":[]}}},"metadata":{}}`), nil
		case base + "tasks_ru":
			return catalogResponse(200, `{"data":{"title":"Задание"}}`), nil
		case base + "tasks_en":
			return catalogResponse(200, `{"data":{"title":"`+mode+`"}}`), nil
		}
		return nil, errors.New("unexpected URL")
	})}
}

func TestQuestCatalogModesAndApproval(t *testing.T) {
	a := testCatalogApp(t)
	for mode, source := range map[string]string{"Regular": "regular", "Pve": "pve", "PvpSeason": "pvp-season"} {
		c, err := a.fetchQuestCatalog(mode, catalogFixture(source))
		if err != nil || c.Mode != mode || c.UpdatedAt <= 0 || c.Token == "" ||
			c.Ru != `{"title":"Задание"}` || !strings.HasPrefix(c.Tasks, `{"tasks":`) {
			t.Fatal(c, err)
		}
		if a.CommitQuestCatalog(mode, "") == nil || a.CommitQuestCatalog("../bad", c.Token) == nil {
			t.Fatal("invalid commit accepted")
		}
		if got, err := a.CachedQuestCatalog(mode); got != nil || err != nil {
			t.Fatal("unapproved update persisted", got, err)
		}
		c.En = "mutated by caller"
		if err := a.CommitQuestCatalog(mode, c.Token); err != nil {
			t.Fatal(err)
		}
		if a.CommitQuestCatalog(mode, c.Token) == nil {
			t.Fatal("token reused")
		}
	}
	reopened := &App{config: a.config}
	for mode, source := range catalogModes {
		c, err := reopened.CachedQuestCatalog(mode)
		if err != nil || c == nil || c.Mode != mode || c.Token != "" || c.En != `{"title":"`+source+`"}` {
			t.Fatal(c, err)
		}
	}
	if _, err := a.FetchQuestCatalog("../../regular"); err == nil {
		t.Fatal("accepted invalid mode")
	}
}

func TestQuestCatalogRefreshAndRollback(t *testing.T) {
	a := testCatalogApp(t)
	first, err := a.fetchQuestCatalog("Pve", catalogFixture("pve"))
	if err != nil {
		t.Fatal(err)
	}
	if err := a.CommitQuestCatalog("Pve", first.Token); err != nil {
		t.Fatal(err)
	}
	revalidate := func(english string) (*QuestCatalog, error) {
		return a.fetchQuestCatalog("Pve", &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) {
			if req.Header.Get("If-None-Match") != `"v1"` {
				t.Error("missing ETag")
			}
			if req.URL.Path == "/pve/tasks_en" {
				return catalogResponse(200, english), nil
			}
			return catalogResponse(304, ""), nil
		})})
	}
	for _, invalid := range []string{`{"data":{}`, `{"data":{"other":"x"}}`, `{"data":null}`} {
		if _, err := revalidate(invalid); err == nil {
			t.Fatal("accepted invalid translation", invalid)
		}
	}
	next, err := revalidate(`{"data":{"title":"new"}}`)
	if err != nil {
		t.Fatal(err)
	}
	replacement, err := revalidate(`{"data":{"title":"newer"}}`)
	if err != nil || a.CommitQuestCatalog("Pve", next.Token) == nil {
		t.Fatal("stale approval", err)
	}
	if got, err := a.CachedQuestCatalog("Pve"); err != nil || got.En != first.En {
		t.Fatal("cache changed before approval", got, err)
	}
	if err := a.CommitQuestCatalog("Pve", replacement.Token); err != nil {
		t.Fatal(err)
	}
	if got, err := a.CachedQuestCatalog("Pve"); err != nil || got.En != replacement.En || got.Ru != first.Ru {
		t.Fatal("inconsistent updated cache", got, err)
	}
	path, _ := a.catalogPath("Pve")
	if err := os.WriteFile(path, []byte("damaged"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := a.CachedQuestCatalog("Pve"); !errors.Is(err, errInvalidCatalog) {
		t.Fatal("corrupt cache read", err)
	}
	c, err := a.fetchQuestCatalog("Pve", catalogFixture("pve"))
	if err != nil || a.CommitQuestCatalog("Pve", c.Token) != nil {
		t.Fatal("could not replace corrupt cache", err)
	}
}

func TestQuestCatalogRequests(t *testing.T) {
	var raw, etag string
	request := func(status int, body string) error {
		return fetchCatalogPart(t.Context(), &http.Client{Transport: testTransport(func(*http.Request) (*http.Response, error) {
			return catalogResponse(status, body), nil
		})}, catalogAPI+"pve/tasks", 32, &raw, &etag)
	}
	if request(304, "") == nil || request(206, `{"data":{}}`) == nil ||
		request(200, `{"data":{"title":"`+strings.Repeat("x", 33)+`"}}`) == nil {
		t.Fatal("accepted incomplete or oversized response")
	}
	attempts := 0
	client := &http.Client{Transport: testTransport(func(*http.Request) (*http.Response, error) {
		attempts++
		if attempts == 1 {
			return catalogResponse(503, ""), nil
		}
		return catalogResponse(200, `{"data":{"title":"quest"}}`), nil
	})}
	if err := fetchCatalogPart(t.Context(), client, catalogAPI+"regular/tasks_en", 64, &raw, &etag); err != nil || attempts != 2 || raw != `{"title":"quest"}` {
		t.Fatal("retry failed", err)
	}
}

func TestQuestCatalogCancellation(t *testing.T) {
	a := testCatalogApp(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	a.ctx = ctx
	started := make(chan struct{}, 3)
	client := &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) {
		started <- struct{}{}
		<-req.Context().Done()
		return nil, req.Context().Err()
	})}
	done := make(chan error, 1)
	go func() { _, err := a.fetchQuestCatalog("Regular", client); done <- err }()
	for range 3 {
		select {
		case <-started:
		case <-time.After(2 * time.Second):
			t.Fatal("catalog resources not fetched in parallel")
		}
	}
	if _, err := a.fetchQuestCatalog("Regular", catalogFixture("regular")); err == nil {
		t.Fatal("concurrent update for same mode")
	}
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("refresh did not stop")
	}
}

func TestQuestCatalogFailedRename(t *testing.T) {
	a := testCatalogApp(t)
	c, err := a.fetchQuestCatalog("Regular", catalogFixture("regular"))
	if err != nil {
		t.Fatal(err)
	}
	path, _ := a.catalogPath("Regular")
	// A directory at the destination prevents replacement on Windows.
	if err := os.MkdirAll(path, 0700); err != nil {
		t.Fatal(err)
	}
	if err := a.CommitQuestCatalog("Regular", c.Token); err == nil {
		t.Fatal("reported success after a failed rename")
	}
	files, err := os.ReadDir(filepath.Dir(path))
	if err != nil || len(files) != 1 || !files[0].IsDir() {
		t.Fatal("temporary file left behind", files, err)
	}
}

func TestQuestCatalogResume(t *testing.T) {
	const whole = `{"data":{"title":"quest"}}`
	for _, scenario := range []string{"resume", "changed tag", "wrong offset", "fresh replacement"} {
		t.Run(scenario, func(t *testing.T) {
			attempts := 0
			client := &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) {
				attempts++
				if attempts == 1 {
					r := catalogResponse(200, whole[:8])
					r.ContentLength = int64(len(whole))
					return r, nil
				}
				if req.Header.Get("Range") != "bytes=8-" || req.Header.Get("If-Range") != `"v1"` || req.Header.Get("Accept-Encoding") != "identity" {
					t.Error("unsafe resume", req.Header)
				}
				r := catalogResponse(206, whole[8:])
				r.Header.Set("Content-Range", "bytes 8-25/26")
				switch scenario {
				case "changed tag":
					r.Header.Set("ETag", `"v2"`)
				case "wrong offset":
					r.Header.Set("Content-Range", "bytes 9-25/26")
				case "fresh replacement":
					r = catalogResponse(200, whole)
					r.Header.Set("ETag", `"v2"`)
				}
				return r, nil
			})}
			var raw, etag string
			err := fetchCatalogPart(t.Context(), client, catalogAPI+"pve/tasks_en", 64, &raw, &etag)
			if scenario == "resume" || scenario == "fresh replacement" {
				if err != nil || raw != `{"title":"quest"}` {
					t.Fatal("incomplete resume", err, raw)
				}
			} else if err == nil || raw != "" || etag != "" {
				t.Fatal("accepted unsafe partial response", raw)
			}
		})
	}
}

func TestInterruptedCatalogUsesVerifiedRanges(t *testing.T) {
	raw := `{"data":{"title":"` + strings.Repeat("a", rangeBytes+120) + `"}}`
	for _, scenario := range []string{"ok", "changed", "offset", "ignored", "oversized"} {
		t.Run(scenario, func(t *testing.T) {
			requests := 0
			client := &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) {
				requests++
				if requests == 1 {
					r := catalogResponse(200, raw[:rangeBytes])
					r.ContentLength = int64(len(raw))
					return r, nil
				}
				start := (requests - 2) * rangeBytes
				end := min(start+rangeBytes, len(raw))
				if requests > 3 || req.Header.Get("Range") != fmt.Sprintf("bytes=%d-%d", start, min(start+rangeBytes-1, len(raw)-1)) ||
					req.Header.Get("If-None-Match") != "" || !req.Close || requests == 3 && req.Header.Get("If-Range") != `"v1"` {
					t.Fatal("invalid range", req.Header)
				}
				r := catalogResponse(206, raw[start:end])
				r.Header.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end-1, len(raw)))
				if scenario == "oversized" {
					r.Header.Set("Content-Range", "bytes 0-16383/9000000")
				}
				if requests == 3 {
					switch scenario {
					case "changed":
						r.Header.Set("ETag", `"v2"`)
					case "offset":
						r.Header.Set("Content-Range", "bytes 1-55/56")
					case "ignored":
						r.StatusCode = 200
					}
				}
				return r, nil
			})}
			body, etag := "previous", `"old"`
			err := fetchCatalogPart(t.Context(), client, catalogAPI+"pve/tasks", maxTaskBytes, &body, &etag)
			if scenario == "ok" {
				if err != nil || requests != 3 || body != raw[8:len(raw)-1] || etag != `"v1"` {
					t.Fatal(err, requests, len(body), etag)
				}
			} else if err == nil || body != "previous" || etag != `"old"` {
				t.Fatal("mixed or invalid data accepted")
			}
		})
	}
}
