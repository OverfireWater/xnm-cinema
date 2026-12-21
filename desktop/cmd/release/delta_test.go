package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"xnm/desktop/internal/update/delta"
)

func captureRun(t *testing.T, args []string) (string, error) {
	t.Helper()
	old := os.Stdout
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	os.Stdout = w
	runErr := run(args)
	w.Close()
	os.Stdout = old
	out, readErr := io.ReadAll(r)
	r.Close()
	if readErr != nil {
		t.Fatal(readErr)
	}
	return string(out), runErr
}

func writePackage(t *testing.T, dir, name string, data []byte) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

func packagePair(base, target string) ([]byte, []byte) {
	b := bytes.Repeat([]byte(base), 20000)
	tgt := bytes.Clone(b)
	copy(tgt[1000:1200], []byte("changed-payload-marker"))
	tgt = append(tgt, []byte("new-build-tail")...)
	return b, tgt
}

func TestDeltaCommand(t *testing.T) {
	for _, tc := range []struct {
		platform       string
		baseName       string
		targetName     string
		from, to, file string
	}{
		{"linux", "qingju_2.4.2-1_amd64.deb", "qingju_2.4.3-1_amd64.deb", "2.4.2-1", "2.4.3-1", "qingju_2.4.2-1_to_2.4.3-1_amd64.qjpatch"},
		{"windows", "qingju_2.4.2_windows_x64_setup.exe", "qingju_2.4.3_windows_x64_setup.exe", "2.4.2", "2.4.3", "qingju_2.4.2_to_2.4.3_x64.qjpatch"},
	} {
		t.Run(tc.platform, func(t *testing.T) {
			dir := t.TempDir()
			baseData, targetData := packagePair(tc.platform, tc.targetName)
			basePath := writePackage(t, dir, tc.baseName, baseData)
			targetPath := writePackage(t, dir, tc.targetName, targetData)
			out := filepath.Join(dir, "patches")
			stdout, err := captureRun(t, []string{"delta", "-base", basePath, "-target", targetPath, "-out", out})
			if err != nil {
				t.Fatal(err)
			}
			var report deltaReport
			if err := json.Unmarshal([]byte(stdout), &report); err != nil {
				t.Fatalf("bad report %q: %v", stdout, err)
			}
			patchPath := filepath.Join(out, tc.file)
			patch, err := os.ReadFile(patchPath)
			if err != nil {
				t.Fatal(err)
			}
			if report.Platform != tc.platform || report.From != tc.from || report.To != tc.to || report.File != tc.file ||
				report.Size != int64(len(patch)) || report.SHA256 != digestBytes(patch) ||
				report.BaseSize != int64(len(baseData)) || report.TargetSize != int64(len(targetData)) {
				t.Fatalf("unexpected report %+v", report)
			}
			restored := filepath.Join(dir, "restored")
			if err := delta.ApplyFile(basePath, patchPath, restored); err != nil {
				t.Fatal(err)
			}
			got, err := os.ReadFile(restored)
			if err != nil || !bytes.Equal(got, targetData) {
				t.Fatal("restored target differs")
			}
			// Deterministic output: a second run produces the same patch bytes.
			stdout2, err := captureRun(t, []string{"delta", "-base", basePath, "-target", targetPath, "-out", out})
			if err != nil {
				t.Fatal(err)
			}
			again, err := os.ReadFile(patchPath)
			if err != nil || !bytes.Equal(again, patch) {
				t.Fatal("delta command is not deterministic")
			}
			if !strings.Contains(stdout2, report.SHA256) {
				t.Fatalf("second report differs: %s", stdout2)
			}
			entries, err := os.ReadDir(out)
			if err != nil || len(entries) != 1 || entries[0].Name() != tc.file {
				t.Fatal("unexpected files in patch directory", entries, err)
			}
		})
	}
}

func TestDeltaCommandRejectsBadVersions(t *testing.T) {
	dir := t.TempDir()
	_, data := packagePair("a", "b")
	writePackage(t, dir, "qingju_2.4.3-1_amd64.deb", data)
	writePackage(t, dir, "qingju_2.4.2-1_amd64.deb", data)
	writePackage(t, dir, "qingju_2.4.4-1_amd64.deb", data)
	writePackage(t, dir, "qingju_2.4.2_windows_x64_setup.exe", data)
	writePackage(t, dir, "not-a-package.deb", data)
	cases := [][]string{
		{"delta", "-base", filepath.Join(dir, "qingju_2.4.3-1_amd64.deb"), "-target", filepath.Join(dir, "qingju_2.4.3-1_amd64.deb"), "-out", dir},
		{"delta", "-base", filepath.Join(dir, "qingju_2.4.4-1_amd64.deb"), "-target", filepath.Join(dir, "qingju_2.4.3-1_amd64.deb"), "-out", dir},
		{"delta", "-base", filepath.Join(dir, "qingju_2.4.2-1_amd64.deb"), "-target", filepath.Join(dir, "qingju_2.4.2_windows_x64_setup.exe"), "-out", dir},
		{"delta", "-base", filepath.Join(dir, "not-a-package.deb"), "-target", filepath.Join(dir, "qingju_2.4.3-1_amd64.deb"), "-out", dir},
		{"delta", "-base", filepath.Join(dir, "missing.deb"), "-target", filepath.Join(dir, "qingju_2.4.3-1_amd64.deb"), "-out", dir},
		{"delta", "-base", filepath.Join(dir, "qingju_2.4.2-1_amd64.deb"), "-out", dir},
		{"delta", "-base", filepath.Join(dir, "qingju_2.4.2-1_amd64.deb"), "-target", filepath.Join(dir, "qingju_2.4.3-1_amd64.deb")},
	}
	for _, args := range cases {
		if err := run(args); err == nil {
			t.Errorf("accepted %v", args)
		}
	}
}

type manifestView struct {
	Schema    int `json:"schema"`
	Platforms map[string]struct {
		Version string `json:"version"`
		Deltas  []struct {
			From   string `json:"from"`
			File   string `json:"file"`
			Size   int64  `json:"size"`
			SHA256 string `json:"sha256"`
		} `json:"deltas"`
	} `json:"platforms"`
}

func prepareSign(t *testing.T) (dir, keys, source, packages, patches string) {
	t.Helper()
	dir = t.TempDir()
	keys = filepath.Join(dir, "keys")
	if err := run([]string{"keygen", "-dir", keys}); err != nil {
		t.Fatal(err)
	}
	source = filepath.Join(dir, "source")
	packages = filepath.Join(dir, "packages")
	patches = filepath.Join(dir, "patches")
	for _, d := range []string{source, packages, patches} {
		if err := os.MkdirAll(d, 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(source, "version.txt"), []byte("2.4.3\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(source, "CHANGELOG.md"), []byte("更新说明\n"), 0600); err != nil {
		t.Fatal(err)
	}
	return
}

func TestSignWithPatches(t *testing.T) {
	_, keys, source, packages, patches := prepareSign(t)
	baseDeb, targetDeb := packagePair("deb-base", "deb-target")
	baseExe, targetExe := packagePair("exe-base", "exe-target")
	writePackage(t, packages, "qingju_2.4.3-1_amd64.deb", targetDeb)
	writePackage(t, packages, "qingju_2.4.3_windows_x64_setup.exe", targetExe)
	writePackage(t, patches, "qingju_2.4.2-1_amd64.deb", baseDeb)
	writePackage(t, patches, "qingju_2.4.2_windows_x64_setup.exe", baseExe)
	debPatch, err := delta.Generate(baseDeb, targetDeb)
	if err != nil {
		t.Fatal(err)
	}
	exePatch, err := delta.Generate(baseExe, targetExe)
	if err != nil {
		t.Fatal(err)
	}
	writePackage(t, patches, "qingju_2.4.2-1_to_2.4.3-1_amd64.qjpatch", debPatch)
	writePackage(t, patches, "qingju_2.4.2_to_2.4.3_x64.qjpatch", exePatch)
	// A second base version for Linux must be sorted numerically in the manifest.
	olderDeb, _ := packagePair("deb-older", "deb-target")
	writePackage(t, patches, "qingju_2.4.1-1_amd64.deb", olderDeb)
	olderPatch, err := delta.Generate(olderDeb, targetDeb)
	if err != nil {
		t.Fatal(err)
	}
	writePackage(t, patches, "qingju_2.4.1-1_to_2.4.3-1_amd64.qjpatch", olderPatch)
	// Unrelated files in the patch directory are ignored.
	writePackage(t, patches, "README.txt", []byte("notes"))

	args := []string{"sign", "-key", filepath.Join(keys, "private.key"), "-source", source, "-packages", packages, "-patches", patches, "-out", packages}
	if err := run(args); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(packages, "update.json"))
	if err != nil {
		t.Fatal(err)
	}
	var view manifestView
	if err := json.Unmarshal(raw, &view); err != nil {
		t.Fatal(err)
	}
	if view.Schema != 1 {
		t.Fatalf("schema changed: %d", view.Schema)
	}
	linux := view.Platforms["linux"]
	if len(linux.Deltas) != 2 || linux.Deltas[0].From != "2.4.1-1" || linux.Deltas[1].From != "2.4.2-1" {
		t.Fatalf("linux deltas not sorted: %+v", linux.Deltas)
	}
	if linux.Deltas[1].File != "qingju_2.4.2-1_to_2.4.3-1_amd64.qjpatch" ||
		linux.Deltas[1].Size != int64(len(debPatch)) || linux.Deltas[1].SHA256 != digestBytes(debPatch) {
		t.Fatalf("linux delta metadata wrong: %+v", linux.Deltas[1])
	}
	windows := view.Platforms["windows"]
	if len(windows.Deltas) != 1 || windows.Deltas[0].From != "2.4.2" ||
		windows.Deltas[0].File != "qingju_2.4.2_to_2.4.3_x64.qjpatch" ||
		windows.Deltas[0].Size != int64(len(exePatch)) || windows.Deltas[0].SHA256 != digestBytes(exePatch) {
		t.Fatalf("windows delta metadata wrong: %+v", windows.Deltas)
	}
	// Deterministic manifest and signature.
	firstManifest, err := os.ReadFile(filepath.Join(packages, "update.json"))
	if err != nil {
		t.Fatal(err)
	}
	firstSig, err := os.ReadFile(filepath.Join(packages, "update.json.sig"))
	if err != nil {
		t.Fatal(err)
	}
	if err := run(args); err != nil {
		t.Fatal(err)
	}
	secondManifest, _ := os.ReadFile(filepath.Join(packages, "update.json"))
	secondSig, _ := os.ReadFile(filepath.Join(packages, "update.json.sig"))
	if !bytes.Equal(firstManifest, secondManifest) || !bytes.Equal(firstSig, secondSig) {
		t.Fatal("signing with patches is not deterministic")
	}
	// Without -patches the manifest has no deltas field at all.
	if err := run([]string{"sign", "-key", filepath.Join(keys, "private.key"), "-source", source, "-packages", packages, "-out", packages}); err != nil {
		t.Fatal(err)
	}
	plain, err := os.ReadFile(filepath.Join(packages, "update.json"))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(plain, []byte("deltas")) {
		t.Fatal("manifest without patches contains deltas")
	}
}

func TestSignRejectsBadPatches(t *testing.T) {
	cases := []struct {
		name  string
		setup func(t *testing.T, patches string, target []byte)
	}{
		{"wrong-target-patch", func(t *testing.T, patches string, target []byte) {
			base, _ := packagePair("deb-base", "deb-target")
			other := append(bytes.Clone(target), []byte("different-target")...)
			p, err := delta.Generate(base, other)
			if err != nil {
				t.Fatal(err)
			}
			writePackage(t, patches, "qingju_2.4.2-1_amd64.deb", base)
			writePackage(t, patches, "qingju_2.4.2-1_to_2.4.3-1_amd64.qjpatch", p)
		}},
		{"missing-base", func(t *testing.T, patches string, target []byte) {
			base, _ := packagePair("deb-base", "deb-target")
			p, _ := delta.Generate(base, target)
			writePackage(t, patches, "qingju_2.4.2-1_to_2.4.3-1_amd64.qjpatch", p)
		}},
		{"wrong-base-file", func(t *testing.T, patches string, target []byte) {
			base, _ := packagePair("deb-base", "deb-target")
			p, _ := delta.Generate(base, target)
			writePackage(t, patches, "qingju_2.4.2-1_amd64.deb", append(bytes.Clone(base), 'x'))
			writePackage(t, patches, "qingju_2.4.2-1_to_2.4.3-1_amd64.qjpatch", p)
		}},
		{"corrupt-patch", func(t *testing.T, patches string, target []byte) {
			base, _ := packagePair("deb-base", "deb-target")
			p, _ := delta.Generate(base, target)
			p[delta.HeaderSize] ^= 0x7f
			writePackage(t, patches, "qingju_2.4.2-1_amd64.deb", base)
			writePackage(t, patches, "qingju_2.4.2-1_to_2.4.3-1_amd64.qjpatch", p)
		}},
		{"bad-patch-name", func(t *testing.T, patches string, target []byte) {
			writePackage(t, patches, "patch.qjpatch", []byte("QJDP1"))
		}},
		{"from-not-older", func(t *testing.T, patches string, target []byte) {
			writePackage(t, patches, "qingju_2.4.3-1_to_2.4.3-1_amd64.qjpatch", []byte("QJDP1"))
		}},
		{"from-newer", func(t *testing.T, patches string, target []byte) {
			writePackage(t, patches, "qingju_2.4.4-1_to_2.4.3-1_amd64.qjpatch", []byte("QJDP1"))
		}},
		{"wrong-target-version", func(t *testing.T, patches string, target []byte) {
			writePackage(t, patches, "qingju_2.4.2-1_to_2.4.4-1_amd64.qjpatch", []byte("QJDP1"))
		}},
		{"wrong-arch-name", func(t *testing.T, patches string, target []byte) {
			writePackage(t, patches, "qingju_2.4.2_to_2.4.3-1_amd64.qjpatch", []byte("QJDP1"))
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, keys, source, packages, patches := prepareSign(t)
			_, targetDeb := packagePair("deb-base", "deb-target")
			_, targetExe := packagePair("exe-base", "exe-target")
			writePackage(t, packages, "qingju_2.4.3-1_amd64.deb", targetDeb)
			writePackage(t, packages, "qingju_2.4.3_windows_x64_setup.exe", targetExe)
			tc.setup(t, patches, targetDeb)
			err := run([]string{"sign", "-key", filepath.Join(keys, "private.key"), "-source", source, "-packages", packages, "-patches", patches, "-out", packages})
			if err == nil {
				t.Fatal("signed release with invalid patch")
			}
			if _, statErr := os.Stat(filepath.Join(packages, "update.json")); statErr == nil {
				t.Fatal("failed sign wrote manifest")
			}
		})
	}
	// Missing patches directory is an error too.
	_, keys, source, packages, _ := prepareSign(t)
	_, targetDeb := packagePair("deb-base", "deb-target")
	_, targetExe := packagePair("exe-base", "exe-target")
	writePackage(t, packages, "qingju_2.4.3-1_amd64.deb", targetDeb)
	writePackage(t, packages, "qingju_2.4.3_windows_x64_setup.exe", targetExe)
	if err := run([]string{"sign", "-key", filepath.Join(keys, "private.key"), "-source", source, "-packages", packages, "-patches", filepath.Join(packages, "missing"), "-out", packages}); err == nil {
		t.Fatal("accepted missing patches directory")
	}
}

func digestBytes(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}
