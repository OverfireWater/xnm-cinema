package update

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Explicit opt-in. Check the tagged release independently on each public mirror.
func TestPublicMirrors(t *testing.T) {
	if os.Getenv("QINGJU_LIVE") != "1" {
		t.Skip("set QINGJU_LIVE=1 to download from both public repositories")
	}
	root := filepath.Join("..", "..", "..")
	local, err := readMaterials(root, false)
	if err != nil {
		t.Fatal(err)
	}
	base, err := local.sourceVersion()
	if err != nil {
		t.Fatal(err)
	}
	c := Client{}
	for _, repo := range mirrors {
		t.Run(repo.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 20*time.Minute)
			defer cancel()
			list, err := c.list(ctx, repo)
			if err != nil {
				t.Fatal(err)
			}
			v, err := parseVersion(base, "windows")
			if err != nil {
				t.Fatal(err)
			}
			rel := list[v]
			if rel.Tag != tagFor(base) {
				t.Fatal("missing release", tagFor(base))
			}
			m, err := c.metadata(ctx, repo, rel.Tag)
			if err != nil {
				t.Fatal(err)
			}
			for k, data := range local {
				if string(data) != string(m[k]) {
					t.Fatalf("mirror content mismatch: %s", k)
				}
			}
			if err = rel.checkAssets(repo, m); err != nil {
				t.Fatal(err)
			}
			for _, platform := range []string{"linux", "windows"} {
				pkg, err := m.verify(platform)
				if err != nil {
					t.Fatal(err)
				}
				pkg.sources = []repository{repo}
				dir := t.TempDir()
				if err = c.Download(ctx, pkg, dir, nil); err != nil {
					t.Fatal(err)
				}
				verified, err := VerifyDir(dir, platform)
				if err != nil {
					t.Fatal(err)
				}
				if strings.SplitN(verified.Version, "-", 2)[0] != base {
					t.Fatal(verified.Version)
				}
				t.Logf("%s %s %d bytes verified", repo.name, verified.File, verified.Size)
			}
		})
	}
}
