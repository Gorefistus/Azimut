//go:build integration && windows

package main

import (
	"context"
	"os"
	"testing"
)

// Optional smoke test of the public GitHub API and the release download.
// Do not launch the downloaded file.
func TestPublicRelease(t *testing.T) {
	if os.Getenv("AZIMUT_VERIFY_PUBLIC_RELEASE") != "1" {
		t.Skip("requires explicit network opt-in")
	}
	ctx := context.Background()
	tag, asset, err := latestRelease(ctx, updatesClient, "0.0.0")
	if err != nil || tag == "" {
		t.Fatalf("invalid latest release: %s %v", tag, err)
	}
	if _, err = stageUpdate(ctx, updatesClient, asset, t.TempDir()); err != nil {
		t.Fatal(err)
	}
	t.Log("verified", tag, asset.Size, asset.Digest)
}
