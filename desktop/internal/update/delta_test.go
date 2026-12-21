//go:build qingju_testkey

package update

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"xnm/desktop/internal/update/delta"
)

const (
	deltaBaseWin = "2.4.9"
	deltaBaseLin = "2.4.9-1"
	baseExeName  = "qingju_2.4.9_windows_x64_setup.exe"
	baseDebName  = "qingju_2.4.9-1_amd64.deb"
)

type deltaFixture struct {
	*fixture
	bases      map[string][]byte // platform -> base installer bytes
	patches    map[string][]byte // platform -> patch bytes
	patchNames map[string]string // platform -> canonical patch name
}

func mustWrite(t *testing.T, path string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
}

func newDeltaFixture(t *testing.T) *deltaFixture {
	t.Helper()
	pub, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	old := testPublicKey
	t.Cleanup(func() { testPublicKey = old })
	testPublicKey = base64.StdEncoding.EncodeToString(pub)

	target := map[string][]byte{
		"windows": bytes.Repeat([]byte("exe"), 100000),
		"linux":   bytes.Repeat([]byte("deb"), 100000),
	}
	base := map[string][]byte{}
	for p, data := range target {
		b := bytes.Clone(data)
		copy(b[100:200], []byte("2.4.9 installed build marker"))
		b = append(b, []byte("-2.4.9-tail-marker")...)
		base[p] = b
	}
	root := t.TempDir()
	src := filepath.Join(root, "source")
	pkg := filepath.Join(root, "packages")
	patches := filepath.Join(root, "patches")
	out := filepath.Join(root, "out")
	mustWrite(t, filepath.Join(src, versionFile), []byte("2.4.10\n"))
	mustWrite(t, filepath.Join(src, notesFile), []byte("测试带中文的日志\n"))
	mustWrite(t, filepath.Join(pkg, exe), target["windows"])
	mustWrite(t, filepath.Join(pkg, deb), target["linux"])
	mustWrite(t, filepath.Join(patches, baseExeName), base["windows"])
	mustWrite(t, filepath.Join(patches, baseDebName), base["linux"])
	patchWin, err := delta.Generate(base["windows"], target["windows"])
	if err != nil {
		t.Fatal(err)
	}
	patchLin, err := delta.Generate(base["linux"], target["linux"])
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]string{
		"windows": DeltaFileName("windows", deltaBaseWin, "2.4.10"),
		"linux":   DeltaFileName("linux", deltaBaseLin, "2.4.10-2"),
	}
	mustWrite(t, filepath.Join(patches, names["windows"]), patchWin)
	mustWrite(t, filepath.Join(patches, names["linux"]), patchLin)
	if err := SignDirWithPatches(key, src, pkg, patches, out); err != nil {
		t.Fatal(err)
	}
	materialsOut, err := readMaterials(out, false)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{"windows", "linux"} {
		if _, err := materialsOut.verify(p); err != nil {
			t.Fatalf("signed release with patches does not verify: %v", err)
		}
	}
	files := map[string][]byte{}
	for _, name := range []string{versionFile, notesFile, manifestFile, signatureFile} {
		if files[name], err = os.ReadFile(filepath.Join(out, name)); err != nil {
			t.Fatal(err)
		}
	}
	files[exe], files[deb] = target["windows"], target["linux"]
	files[baseExeName], files[baseDebName] = base["windows"], base["linux"]
	files[names["windows"]], files[names["linux"]] = patchWin, patchLin
	return &deltaFixture{
		fixture:    &fixture{key: key, files: files},
		bases:      base,
		patches:    map[string][]byte{"windows": patchWin, "linux": patchLin},
		patchNames: names,
	}
}

func (f *deltaFixture) baseFile(t *testing.T, platform string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), map[string]string{"windows": baseExeName, "linux": baseDebName}[platform])
	if err := os.WriteFile(path, f.bases[platform], 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

func (f *deltaFixture) counts(t *testing.T, change func(string, *http.Response)) (*Client, *atomic.Int64, *atomic.Int64) {
	t.Helper()
	c := f.client(t, change)
	inner := c.transport
	var patches, packages atomic.Int64
	c.transport = roundTrip(func(req *http.Request) (*http.Response, error) {
		path := req.URL.Path
		switch {
		case strings.HasSuffix(path, ".qjpatch"):
			patches.Add(1)
		case strings.HasSuffix(path, ".exe") || strings.HasSuffix(path, ".deb"):
			packages.Add(1)
		}
		return inner.RoundTrip(req)
	})
	return c, &patches, &packages
}

func requireEmptyDir(t *testing.T, dir string) {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("failed delta left files in %s: %v", dir, entries)
	}
}

func TestDeltaPathSelected(t *testing.T) {
	f := newDeltaFixture(t)
	c, patchCalls, packageCalls := f.counts(t, nil)
	for _, tc := range []struct {
		platform, current, target, file string
	}{
		{"windows", deltaBaseWin, "2.4.10", exe},
		{"linux", deltaBaseLin, "2.4.10-2", deb},
	} {
		t.Run(tc.platform, func(t *testing.T) {
			cand, err := c.Check(t.Context(), tc.current, tc.platform)
			if err != nil || cand == nil {
				t.Fatal(cand, err)
			}
			if cand.Version != tc.target || cand.File != tc.file {
				t.Fatalf("wrong candidate %+v", cand)
			}
			basePath := f.baseFile(t, tc.platform)
			dir := t.TempDir()
			var last int64
			var calls int
			method, err := c.Delta(t.Context(), cand, tc.current, basePath, dir, func(n int64) {
				if n <= last {
					t.Errorf("progress not increasing: %d after %d", n, last)
				}
				last = n
				calls++
			})
			if err != nil {
				t.Fatal(err)
			}
			if DeltaMethod != "增量包更新" || method != DeltaMethod {
				t.Fatalf("method %q", method)
			}
			if calls == 0 || last != int64(len(f.patches[tc.platform])) {
				t.Fatalf("progress last=%d calls=%d want patch size %d", last, calls, len(f.patches[tc.platform]))
			}
			got, err := os.ReadFile(filepath.Join(dir, tc.file))
			if err != nil || !bytes.Equal(got, f.files[tc.file]) {
				t.Fatal("rebuilt installer differs", err)
			}
			verified, err := VerifyDir(dir, tc.platform)
			if err != nil || verified.Version != tc.target {
				t.Fatal("VerifyDir after delta", verified, err)
			}
			if patchCalls.Load() == 0 || packageCalls.Load() != 0 {
				t.Fatalf("patch calls=%d full package calls=%d", patchCalls.Load(), packageCalls.Load())
			}
		})
	}
}

func TestDeltaFallbackToFullDownload(t *testing.T) {
	for _, mode := range []string{"missing", "offline", "partial", "hash", "no-delta", "wrong-base"} {
		t.Run(mode, func(t *testing.T) {
			f := newDeltaFixture(t)
			patchName := f.patchNames["windows"]
			change := func(u string, r *http.Response) {
				if !strings.HasSuffix(u, patchName) {
					return
				}
				switch mode {
				case "missing":
					r.StatusCode = 404
					r.Body = io.NopCloser(bytes.NewReader(nil))
				case "offline":
					r.StatusCode = 503
					r.Body = io.NopCloser(bytes.NewReader(nil))
				case "partial":
					r.ContentLength = -1
					r.Body = io.NopCloser(bytes.NewReader(f.patches["windows"][:len(f.patches["windows"])/2]))
				case "hash":
					bad := bytes.Clone(f.patches["windows"])
					bad[len(bad)-1] ^= 1
					*r = *response(200, bad)
				}
			}
			c := f.client(t, change)
			cand, err := c.Check(t.Context(), deltaBaseWin, "windows")
			if err != nil || cand == nil {
				t.Fatal(cand, err)
			}
			basePath := f.baseFile(t, "windows")
			current := deltaBaseWin
			if mode == "no-delta" {
				current = "2.4.8"
			}
			if mode == "wrong-base" {
				basePath = filepath.Join(t.TempDir(), "wrong.bin")
				if err := os.WriteFile(basePath, f.files[exe], 0600); err != nil {
					t.Fatal(err)
				}
			}
			dir := t.TempDir()
			method, err := c.Delta(t.Context(), cand, current, basePath, dir, nil)
			if err == nil || method != "" {
				t.Fatalf("delta unexpectedly succeeded: %q", method)
			}
			if mode == "no-delta" && !errors.Is(err, errNoDelta) {
				t.Fatalf("expected errNoDelta, got %v", err)
			}
			requireEmptyDir(t, dir)
			// The caller can now fall back to the full installer download.
			if err := c.Download(t.Context(), cand, dir, nil); err != nil {
				t.Fatal(err)
			}
			verified, err := VerifyDir(dir, "windows")
			if err != nil || verified.Version != "2.4.10" {
				t.Fatal(verified, err)
			}
		})
	}
}

func TestDeltaInsufficientDiskSpace(t *testing.T) {
	f := newDeltaFixture(t)
	c := f.client(t, nil)
	cand, err := c.Check(t.Context(), deltaBaseWin, "windows")
	if err != nil || cand == nil {
		t.Fatal(cand, err)
	}
	old := diskFree
	diskFree = func(string) (uint64, error) { return 1 << 20, nil }
	t.Cleanup(func() { diskFree = old })
	dir := t.TempDir()
	method, err := c.Delta(t.Context(), cand, deltaBaseWin, f.baseFile(t, "windows"), dir, nil)
	if err == nil || method != "" || !strings.Contains(err.Error(), "磁盘空间不足") {
		t.Fatalf("expected disk space error, got %q %v", method, err)
	}
	requireEmptyDir(t, dir)
	if err := c.Download(t.Context(), cand, dir, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := VerifyDir(dir, "windows"); err != nil {
		t.Fatal(err)
	}
}

func TestDeltaRejectsPatchWithWrongTarget(t *testing.T) {
	f := newDeltaFixture(t)
	name := f.patchNames["windows"]
	evilTarget := append(bytes.Clone(f.files[exe]), []byte("evil-target")...)
	evilPatch, err := delta.Generate(f.bases["windows"], evilTarget)
	if err != nil {
		t.Fatal(err)
	}
	// The patch is internally valid and matches the manifest entry, but it
	// rebuilds a different package than the one signed in the manifest.
	f.files[name] = evilPatch
	reSignManifest(t, f.fixture, func(doc *manifest) {
		a := doc.Platforms["windows"]
		a.Deltas[0].Size = int64(len(evilPatch))
		a.Deltas[0].SHA256 = digest(evilPatch)
		doc.Platforms["windows"] = a
	})
	c := f.client(t, nil)
	cand, err := c.Check(t.Context(), deltaBaseWin, "windows")
	if err != nil || cand == nil {
		t.Fatal(cand, err)
	}
	dir := t.TempDir()
	if _, err := c.Delta(t.Context(), cand, deltaBaseWin, f.baseFile(t, "windows"), dir, nil); err == nil {
		t.Fatal("accepted patch that rebuilds a different target")
	}
	requireEmptyDir(t, dir)
	if err := c.Download(t.Context(), cand, dir, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := VerifyDir(dir, "windows"); err != nil {
		t.Fatal(err)
	}
}

func TestDeltaProgressMonotonicOnRetry(t *testing.T) {
	f := newDeltaFixture(t)
	patchName := f.patchNames["windows"]
	var calls atomic.Int32
	c := f.client(t, func(u string, r *http.Response) {
		if strings.HasPrefix(u, mirrors[0].downloads) && strings.HasSuffix(u, patchName) {
			if calls.Add(1) == 1 {
				r.ContentLength = -1
				r.Body = io.NopCloser(bytes.NewReader(f.patches["windows"][:len(f.patches["windows"])/2]))
			}
		}
	})
	cand, err := c.Check(t.Context(), deltaBaseWin, "windows")
	if err != nil || cand == nil {
		t.Fatal(cand, err)
	}
	var last int64
	method, err := c.Delta(t.Context(), cand, deltaBaseWin, f.baseFile(t, "windows"), t.TempDir(), func(n int64) {
		if n <= last || n > int64(len(f.patches["windows"])) {
			t.Errorf("progress %d after %d", n, last)
		}
		last = n
	})
	if err != nil || method != DeltaMethod {
		t.Fatal(method, err)
	}
	if calls.Load() != 2 {
		t.Fatalf("expected one retry, got %d requests", calls.Load())
	}
	if last != int64(len(f.patches["windows"])) {
		t.Fatalf("final progress %d, want %d", last, len(f.patches["windows"]))
	}
}

func TestDeltaInvalidArguments(t *testing.T) {
	f := newDeltaFixture(t)
	c := f.client(t, nil)
	cand, err := c.Check(t.Context(), deltaBaseWin, "windows")
	if err != nil || cand == nil {
		t.Fatal(cand, err)
	}
	basePath := f.baseFile(t, "windows")
	if _, err := c.Delta(t.Context(), nil, deltaBaseWin, basePath, t.TempDir(), nil); err == nil {
		t.Fatal("accepted nil candidate")
	}
	if _, err := c.Delta(t.Context(), cand, "", basePath, t.TempDir(), nil); err == nil {
		t.Fatal("accepted empty current version")
	}
	if _, err := c.Delta(t.Context(), cand, "bad", basePath, t.TempDir(), nil); err == nil {
		t.Fatal("accepted invalid current version")
	}
	if _, err := c.Delta(t.Context(), cand, deltaBaseWin, "", t.TempDir(), nil); err == nil {
		t.Fatal("accepted empty base path")
	}
	if _, err := c.Delta(t.Context(), cand, deltaBaseWin, filepath.Join(t.TempDir(), "missing"), t.TempDir(), nil); err == nil {
		t.Fatal("accepted missing base package")
	}
	changed := *cand
	changed.File = "../fake"
	if _, err := c.Delta(t.Context(), &changed, deltaBaseWin, basePath, t.TempDir(), nil); err == nil {
		t.Fatal("accepted changed candidate")
	}
}

func reSignManifest(t *testing.T, f *fixture, mutate func(*manifest)) {
	t.Helper()
	var doc manifest
	if err := json.Unmarshal(f.files[manifestFile], &doc); err != nil {
		t.Fatal(err)
	}
	mutate(&doc)
	data, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	data = append(data, '\n')
	f.files[manifestFile] = data
	f.files[signatureFile] = []byte(base64.StdEncoding.EncodeToString(ed25519.Sign(f.key, data)) + "\n")
}

func signedMaterials(t *testing.T, f *fixture, doc manifest) materials {
	t.Helper()
	data, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	data = append(data, '\n')
	return materials{
		versionFile: f.files[versionFile], notesFile: f.files[notesFile],
		manifestFile:  data,
		signatureFile: []byte(base64.StdEncoding.EncodeToString(ed25519.Sign(f.key, data)) + "\n"),
	}
}

func TestManifestDeltaValidation(t *testing.T) {
	f := newDeltaFixture(t)
	var baseDoc manifest
	if err := json.Unmarshal(f.files[manifestFile], &baseDoc); err != nil {
		t.Fatal(err)
	}
	if baseDoc.Schema != 1 {
		t.Fatalf("schema must stay 1, got %d", baseDoc.Schema)
	}
	if !bytes.Contains(f.files[manifestFile], []byte(`"deltas"`)) {
		t.Fatal("manifest missing deltas")
	}
	m := signedMaterials(t, f.fixture, baseDoc)
	for _, p := range []string{"windows", "linux"} {
		if _, err := m.verify(p); err != nil {
			t.Fatalf("valid manifest rejected for %s: %v", p, err)
		}
	}

	mutations := []struct {
		name     string
		platform string
		mutate   func(*artifact)
	}{
		{"empty-from", "windows", func(a *artifact) { a.Deltas[0].From = "" }},
		{"from-equals-target", "windows", func(a *artifact) { a.Deltas[0].From = "2.4.10" }},
		{"from-newer", "windows", func(a *artifact) { a.Deltas[0].From = "2.4.11" }},
		{"windows-revision", "windows", func(a *artifact) { a.Deltas[0].From = "2.4.9-1" }},
		{"linux-no-revision", "linux", func(a *artifact) { a.Deltas[0].From = "2.4.9" }},
		{"duplicate-from", "windows", func(a *artifact) { a.Deltas = append(a.Deltas, a.Deltas[0]) }},
		{"bad-file-name", "windows", func(a *artifact) { a.Deltas[0].File = "patch.qjpatch" }},
		{"path-file-name", "windows", func(a *artifact) { a.Deltas[0].File = "../" + a.Deltas[0].File }},
		{"wrong-arch-file", "windows", func(a *artifact) { a.Deltas[0].File = DeltaFileName("linux", a.Deltas[0].From, a.Version) }},
		{"wrong-to-file", "windows", func(a *artifact) { a.Deltas[0].File = DeltaFileName("windows", a.Deltas[0].From, "2.4.9") }},
		{"zero-size", "windows", func(a *artifact) { a.Deltas[0].Size = 0 }},
		{"negative-size", "windows", func(a *artifact) { a.Deltas[0].Size = -1 }},
		{"oversize", "windows", func(a *artifact) { a.Deltas[0].Size = maxDelta + 1 }},
		{"uppercase-hash", "windows", func(a *artifact) { a.Deltas[0].SHA256 = strings.ToUpper(a.Deltas[0].SHA256) }},
		{"short-hash", "windows", func(a *artifact) { a.Deltas[0].SHA256 = "abcd" }},
		{"non-hex-hash", "windows", func(a *artifact) { a.Deltas[0].SHA256 = strings.Repeat("z", 64) }},
	}
	for _, tc := range mutations {
		t.Run(tc.name, func(t *testing.T) {
			doc := baseDoc
			doc.Platforms = map[string]artifact{}
			for p, a := range baseDoc.Platforms {
				a.Deltas = append([]deltaEntry(nil), a.Deltas...)
				doc.Platforms[p] = a
			}
			a := doc.Platforms[tc.platform]
			tc.mutate(&a)
			doc.Platforms[tc.platform] = a
			bad := signedMaterials(t, f.fixture, doc)
			// Deltas on either platform are part of the signed document and are
			// validated even when the other platform is selected.
			for _, p := range []string{"windows", "linux"} {
				if _, err := bad.verify(p); err == nil {
					t.Errorf("accepted bad %s delta while verifying %s", tc.platform, p)
				}
			}
		})
	}
}

// The published 2.4.2 client decodes the manifest with a struct that has no
// deltas field. Keeping schema 1 and additive JSON fields means it still
// verifies the signature and reads every package field it understands.
func TestManifestLegacyClientCompatibility(t *testing.T) {
	f := newDeltaFixture(t)
	var legacy struct {
		Project   string `json:"project"`
		Channel   string `json:"channel"`
		Tag       string `json:"tag"`
		Schema    int    `json:"schema"`
		Version   string `json:"version"`
		Platforms map[string]struct {
			Arch    string `json:"arch"`
			Version string `json:"version"`
			File    string `json:"file"`
			Size    int64  `json:"size"`
			SHA256  string `json:"sha256"`
		} `json:"platforms"`
	}
	if err := json.Unmarshal(f.files[manifestFile], &legacy); err != nil {
		t.Fatal(err)
	}
	if legacy.Schema != 1 || legacy.Project != project || legacy.Channel != channel || legacy.Tag != testTag {
		t.Fatalf("legacy view broken: %+v", legacy)
	}
	for _, p := range []string{"windows", "linux"} {
		a, ok := legacy.Platforms[p]
		if !ok || a.File == "" || a.Size != int64(len(f.files[a.File])) || a.SHA256 != digest(f.files[a.File]) {
			t.Fatalf("legacy package view broken for %s: %+v", p, a)
		}
	}
	// Signature covers the raw manifest bytes, so deltas are signed as well.
	if !ed25519.Verify(f.key.Public().(ed25519.PublicKey), f.files[manifestFile], mustBase64(t, f.files[signatureFile])) {
		t.Fatal("manifest signature does not cover deltas")
	}
}

func mustBase64(t *testing.T, data []byte) []byte {
	t.Helper()
	out, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(data)))
	if err != nil {
		t.Fatal(err)
	}
	return out
}
