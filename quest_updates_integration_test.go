//go:build integration && windows

package main

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"
)

// Verify the real HTTPS request and response envelope without touching the
// user's quest cache or sending profile data.
func TestPublicQuestLocale(t *testing.T) {
	if os.Getenv("AZIMUT_VERIFY_PUBLIC_QUESTS") != "1" {
		t.Skip("requires explicit network opt-in")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	var raw, etag string
	if err := fetchCatalogPart(ctx, catalogClient, catalogAPI+"pvp-season/tasks_en", maxLanguageBytes, &raw, &etag); err != nil {
		t.Fatal(err)
	}
	var translations map[string]string
	if json.Unmarshal([]byte(raw), &translations) != nil || len(translations) == 0 {
		t.Fatal("invalid English season translations")
	}
	t.Log("seasonal translations", len(translations), "bytes", len(raw), "ETag available", etag != "")
}

func TestPublicQuestCatalog(t *testing.T) {
	if os.Getenv("AZIMUT_VERIFY_PUBLIC_QUESTS") != "1" {
		t.Skip("requires explicit network opt-in")
	}
	a := testCatalogApp(t)
	c, err := a.FetchQuestCatalog("PvpSeason")
	if err != nil {
		t.Fatal(err)
	}
	if err := a.CommitQuestCatalog(c.Mode, c.Token); err != nil {
		t.Fatal(err)
	}
	got, err := a.CachedQuestCatalog(c.Mode)
	if err != nil || got.Tasks != c.Tasks || got.Ru != c.Ru || got.En != c.En {
		t.Fatal("cache mismatch", err)
	}
	t.Log("verified live seasonal data and both translations", len(c.Tasks), len(c.Ru), len(c.En))
}
