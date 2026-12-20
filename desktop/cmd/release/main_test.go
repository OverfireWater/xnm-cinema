package main

import (
	"bytes"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestReleaseCLI(t *testing.T) {
	dir := t.TempDir()
	keys := filepath.Join(dir, "keys")
	pkg := t.TempDir()
	if err := run([]string{"keygen", "-dir", keys}); err != nil {
		t.Fatal(err)
	}
	if err := run([]string{"keygen", "-dir", keys}); err == nil {
		t.Fatal("overwrote existing key")
	}
	private := filepath.Join(keys, "private.key")
	info, err := os.Stat(private)
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0600 {
		t.Fatal(info.Mode())
	}
	public, err := os.ReadFile(filepath.Join(keys, "public.key"))
	if err != nil {
		t.Fatal(err)
	}
	write := func(dir, name, content string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(dir, "version.txt", "2.4.2\n")
	write(dir, "CHANGELOG.md", "更新说明\n")
	write(pkg, "qingju_2.4.2_windows_x64_setup.exe", "exe")
	sign := []string{"sign", "-key", private, "-source", dir, "-packages", pkg, "-out", pkg}
	if err = run(sign); err == nil {
		t.Fatal("accepted missing package")
	}
	write(pkg, "qingju_2.4.2-1_amd64.deb", "deb")
	var last []byte
	for i := 0; i < 2; i++ {
		if err = run(sign); err != nil {
			t.Fatal(err)
		}
		sig, err := os.ReadFile(filepath.Join(pkg, "update.json.sig"))
		if err != nil {
			t.Fatal(err)
		}
		if last != nil && !bytes.Equal(sig, last) {
			t.Fatal("non-deterministic signature")
		}
		last = sig
	}
	verify := []string{"verify", "-platform", "linux", "-dir", pkg}
	if err = run(verify); err == nil {
		t.Fatal("accepted unrelated key")
	}
	if testing.Short() {
		return
	}
	// Check the exact linker variable and build constraints used by downstream installers.
	ld := "-X xnm/desktop/internal/update.testPublicKey=" + strings.TrimSpace(string(public))
	for _, tag := range []string{"qingju_testkey", ""} {
		args := []string{"run", "-buildvcs=false", "-tags", tag, "-ldflags", ld, "."}
		out, err := exec.CommandContext(t.Context(), "go", append(args, verify...)...).CombinedOutput()
		if tag == "" {
			if err == nil || !bytes.Contains(out, []byte("签名校验失败")) {
				t.Fatalf("production accepted injected key: %v %s", err, out)
			}
			continue
		}
		if err != nil {
			t.Fatalf("test build: %v %s", err, out)
		}
		var result struct {
			Version string
			Size    int64
		}
		if json.Unmarshal(out, &result) != nil || result.Version != "2.4.2-1" || result.Size != 3 {
			t.Fatalf("unexpected CLI output: %s", out)
		}
	}
}
func TestBadArguments(t *testing.T) {
	for _, args := range [][]string{nil, {"foo"}, {"keygen"}, {"sign"}, {"check", "-platform", "linux"}, {"check", "-platform", "linux", "-current", "2.4.2", "-exact", "2.4.2"}, {"verify", "-platform", "windows"}, {"verify", "-platform", "android"}} {
		if err := run(args); err == nil {
			t.Error(args)
		}
	}
}
