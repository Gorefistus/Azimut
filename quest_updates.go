package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Each payload contains the JSON API's data object, without the response
// envelope. Keep the three responses together so a partial refresh can never
// mix objectives with a different set of translations.
type QuestCatalog struct {
	Mode          string
	UpdatedAt     int64
	Tasks, Ru, En string
	Token         string `json:",omitempty"`
}

type cachedCatalog struct {
	QuestCatalog
	ETags [3]string
}

type questCatalogStore struct {
	mu      sync.Mutex
	pending map[string]*cachedCatalog // nil value while downloading this mode
}

var catalogModes = map[string]string{
	"Regular": "regular", "Pve": "pve", "PvpSeason": "pvp-season",
}

const (
	catalogAPI       = "https://json.tarkov.dev/"
	maxTaskBytes     = 8 << 20
	maxLanguageBytes = 2 << 20
	maxCatalogBytes  = 2 * (maxTaskBytes + 2*maxLanguageBytes)
)

var catalogClient = &http.Client{
	// Some connections to this CDN drop HTTP/2 streams after the first
	// 16 KiB. Keep HTTPS and compression, using HTTP/1.1 for this feed.
	Transport: &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           (&net.Dialer{Timeout: 15 * time.Second}).DialContext,
		TLSHandshakeTimeout:   15 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
		IdleConnTimeout:       30 * time.Second,
	},
	Timeout:       35 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

var errInvalidCatalog = errors.New("invalid quest catalog")

func (a *App) catalogPath(mode string) (string, error) {
	dir, ok := catalogModes[mode]
	if !ok || a.config == "" {
		return "", errInvalidCatalog
	}
	return filepath.Join(filepath.Dir(a.config), "quest-catalogs", dir+".json"), nil
}

func (c *cachedCatalog) valid(mode string) bool {
	if c.Mode != mode || c.UpdatedAt <= 0 || c.UpdatedAt > time.Now().Add(time.Minute).UnixMilli() ||
		len(c.Tasks) > maxTaskBytes || len(c.Ru) > maxLanguageBytes || len(c.En) > maxLanguageBytes {
		return false
	}
	var data struct {
		Tasks map[string]struct {
			ID, Name   string
			Objectives json.RawMessage
		}
	}
	if json.Unmarshal([]byte(c.Tasks), &data) != nil || len(data.Tasks) == 0 {
		return false
	}
	for id, q := range data.Tasks {
		if !questKey.MatchString(id) || q.ID != id || q.Name == "" || len(q.Objectives) == 0 || q.Objectives[0] != '[' {
			return false
		}
	}
	for _, raw := range []string{c.Ru, c.En} {
		var names map[string]string
		if json.Unmarshal([]byte(raw), &names) != nil || len(names) == 0 {
			return false
		}
		// Isolated missing translations can be handled by the UI. Reject
		// incomplete responses that lack more than 20% of quest names.
		matches := 0
		for _, q := range data.Tasks {
			if names[q.Name] != "" {
				matches++
			}
		}
		if matches*5 < len(data.Tasks)*4 {
			return false
		}
	}
	return true
}

func readQuestCatalog(path, mode string) (*cachedCatalog, error) {
	f, err := os.Open(path)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxCatalogBytes+1))
	var c cachedCatalog
	if err != nil || len(b) > maxCatalogBytes || !utf8.Valid(b) ||
		json.Unmarshal(b, &c) != nil || !c.valid(mode) || c.Token != "" {
		return nil, errInvalidCatalog
	}
	return &c, nil
}

func (a *App) CachedQuestCatalog(mode string) (*QuestCatalog, error) {
	path, err := a.catalogPath(mode)
	if err != nil {
		return nil, err
	}
	c, err := readQuestCatalog(path, mode)
	if c == nil {
		return nil, err
	}
	return &c.QuestCatalog, nil
}

// Some connections repeatedly stall on large responses. Only fall back after
// an interrupted download. Read one range at a time per file, with an upper
// bound on requests and a strong ETag to pin the version across responses.
const rangeBytes = 16 << 10

func rangedCatalog(ctx context.Context, client *http.Client, original *http.Request, limit int64) ([]byte, string, error) {
	var data []byte
	var tag string
	var total int64
	for part := 0; part < 192; part++ {
		start := int64(len(data))
		end := start + rangeBytes - 1
		if total > 0 {
			end = min(end, total-1)
		}
		for attempt := 0; ; attempt++ {
			child, cancel := context.WithTimeout(ctx, 5*time.Second)
			req := original.Clone(child)
			req.Close = true
			req.Header.Del("If-None-Match")
			req.Header.Set("Accept-Encoding", "identity")
			req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, end))
			if tag != "" {
				req.Header.Set("If-Range", tag)
			}
			res, err := client.Do(req)
			var b []byte
			if err == nil {
				revision := res.Header.Get("ETag")
				contentRange := res.Header.Get("Content-Range")
				if start == 0 {
					tag = revision
					if _, err := fmt.Sscanf(contentRange, "bytes 0-%d/%d", &end, &total); err != nil {
						total = 0
					}
					end = min(rangeBytes, total) - 1
				}
				if res.StatusCode != http.StatusPartialContent || res.Header.Get("Content-Encoding") != "" ||
					total <= 0 || total > min(limit, 192*rangeBytes) || len(tag) < 3 || tag[0] != '"' || tag[len(tag)-1] != '"' ||
					revision != tag || contentRange != fmt.Sprintf("bytes %d-%d/%d", start, end, total) {
					res.Body.Close()
					cancel()
					return nil, "", errInvalidCatalog
				}
				b, err = io.ReadAll(io.LimitReader(res.Body, end-start+2))
				res.Body.Close()
				if err == nil && int64(len(b)) != end-start+1 {
					err = io.ErrUnexpectedEOF
				}
			}
			cancel()
			if err == nil {
				data = append(data, b...)
				break
			}
			if attempt >= 3 || ctx.Err() != nil {
				return nil, "", err
			}
		}
		if int64(len(data)) == total {
			return data, tag, nil
		}
	}
	return nil, "", errInvalidCatalog
}

// Each GET is either a conditional refresh of a validated cached payload or
// a full request. Retry transient failures within the shared deadline.
func fetchCatalogPart(ctx context.Context, client *http.Client, url string, limit int64, payload, etag *string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "Azimut/"+currentVersion)
	req.Header.Set("Accept", "application/json")
	if *etag != "" && *payload != "" {
		req.Header.Set("If-None-Match", *etag)
	}
	var partial []byte
	var tag string
	var total int64
	for attempt := 0; attempt < 3; attempt++ {
		if attempt != 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(500 * time.Millisecond):
			}
		}
		var res *http.Response
		res, err = client.Do(req)
		if err != nil {
			continue
		}
		if res.StatusCode == http.StatusPartialContent {
			// Never splice different versions or byte positions. A 200 on
			// retry means the server sent the entire replacement instead.
			want := fmt.Sprintf("bytes %d-%d/%d", len(partial), total-1, total)
			if len(partial) == 0 || res.Header.Get("ETag") != tag || res.Header.Get("Content-Range") != want || res.Header.Get("Content-Encoding") != "" {
				res.Body.Close()
				return errInvalidCatalog
			}
		} else if res.StatusCode == http.StatusOK {
			partial = nil
			total = res.ContentLength
			tag = res.Header.Get("ETag")
			if total > limit {
				res.Body.Close()
				return errInvalidCatalog
			}
		} else {
			res.Body.Close()
			if res.StatusCode == http.StatusNotModified && req.Header.Get("If-None-Match") != "" {
				return nil
			}
			err = fmt.Errorf("quest catalog HTTP %d", res.StatusCode)
			if res.StatusCode >= 500 || res.StatusCode == http.StatusRequestTimeout {
				continue
			}
			return err
		}
		var b []byte
		b, err = io.ReadAll(io.LimitReader(res.Body, limit-int64(len(partial))+1))
		res.Body.Close()
		if partial != nil {
			b = append(partial, b...)
		}
		if int64(len(b)) > limit {
			return errInvalidCatalog
		}
		if err == nil && total > 0 && int64(len(b)) != total {
			err = io.ErrUnexpectedEOF
		}
		if err != nil && attempt == 0 && ctx.Err() == nil && (len(b) >= rangeBytes || errors.Is(err, context.DeadlineExceeded)) {
			b, tag, err = rangedCatalog(ctx, client, req, limit)
			if err != nil {
				return err
			}
		}
		if err != nil {
			// A compressed response cannot be resumed at a decoded offset.
			// Prefer a normal compressed GET until a body actually breaks.
			req = req.Clone(ctx)
			req.Header.Set("Accept-Encoding", "identity")
			req.Header.Del("If-None-Match")
			req.Header.Del("If-Range")
			req.Header.Del("Range")
			partial = nil
			if !res.Uncompressed && res.Header.Get("Content-Encoding") == "" &&
				len(b) > 0 && int64(len(b)) < total && strings.HasPrefix(tag, `"`) && strings.HasSuffix(tag, `"`) {
				partial = b
				req.Header.Set("Range", fmt.Sprintf("bytes=%d-", len(b)))
				req.Header.Set("If-Range", tag)
			}
			continue
		}
		var response struct{ Data json.RawMessage }
		if !utf8.Valid(b) || json.Unmarshal(b, &response) != nil ||
			len(response.Data) == 0 || response.Data[0] != '{' {
			return errInvalidCatalog
		}
		*payload, *etag = string(response.Data), tag
		return nil
	}
	return err
}

func (a *App) FetchQuestCatalog(mode string) (*QuestCatalog, error) {
	return a.fetchQuestCatalog(mode, catalogClient)
}

func (a *App) fetchQuestCatalog(mode string, client *http.Client) (*QuestCatalog, error) {
	path, err := a.catalogPath(mode)
	if err != nil {
		return nil, err
	}
	store := &a.questCatalogs
	store.mu.Lock()
	if pending, ok := store.pending[mode]; ok && pending == nil {
		store.mu.Unlock()
		return nil, errors.New("quest catalog refresh in progress")
	}
	if store.pending == nil {
		store.pending = make(map[string]*cachedCatalog)
	}
	store.pending[mode] = nil
	store.mu.Unlock()

	// A corrupt cache must not prevent a clean download.
	c, _ := readQuestCatalog(path, mode)
	if c == nil {
		c = &cachedCatalog{}
	}
	ctx, cancel := context.WithTimeout(a.ctx, 6*time.Minute)
	defer cancel()
	base := catalogAPI + catalogModes[mode] + "/"
	var wg sync.WaitGroup
	var firstErr error
	var once sync.Once
	for i, part := range []struct {
		name    string
		limit   int64
		payload *string
	}{{"tasks", maxTaskBytes, &c.Tasks}, {"tasks_ru", maxLanguageBytes, &c.Ru}, {"tasks_en", maxLanguageBytes, &c.En}} {
		wg.Go(func() {
			if err := fetchCatalogPart(ctx, client, base+part.name, part.limit, part.payload, &c.ETags[i]); err != nil {
				once.Do(func() { firstErr = err; cancel() })
			}
		})
	}
	wg.Wait()
	c.Mode, c.UpdatedAt = mode, time.Now().UnixMilli()
	if firstErr == nil && !c.valid(mode) {
		firstErr = errInvalidCatalog
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	if firstErr != nil {
		delete(store.pending, mode)
		return nil, firstErr
	}
	c.Token = rand.Text()
	store.pending[mode] = c
	result := c.QuestCatalog
	return &result, nil
}

// Only the frontend can confirm that the downloaded data produced a usable
// map and quest list. Accept its token, never a path or a rewritten payload.
func (a *App) CommitQuestCatalog(mode, token string) error {
	path, err := a.catalogPath(mode)
	if err != nil {
		return err
	}
	store := &a.questCatalogs
	store.mu.Lock()
	defer store.mu.Unlock()
	pending := store.pending[mode]
	if pending == nil || pending.Token != token {
		return errors.New("stale quest catalog")
	}
	c := *pending
	c.Token = ""
	data, err := json.Marshal(c)
	if err != nil || len(data) > maxCatalogBytes {
		return errInvalidCatalog
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".catalog-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	// Same-directory rename uses MoveFileEx(REPLACE_EXISTING) on Windows.
	if err := os.Rename(f.Name(), path); err != nil {
		return err
	}
	delete(store.pending, mode)
	return nil
}
