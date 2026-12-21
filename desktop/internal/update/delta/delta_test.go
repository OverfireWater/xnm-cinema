package delta

import (
	"bytes"
	"compress/flate"
	"crypto/sha256"
	"encoding/binary"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	realDeb = "qingju_2.4.2-1_amd64.deb"
	realExe = "qingju_2.4.2_windows_x64_setup.exe"
)

func releaseFile(t *testing.T, name string) string {
	t.Helper()
	path := filepath.Join("..", "..", "..", "..", "release", "v2.4.2-adfree", name)
	if _, err := os.Stat(path); err != nil {
		t.Skipf("真实安装包不存在: %v", err)
	}
	return path
}

// alteredTarget derives a realistic changed package from base: overwritten
// header bytes, an inserted block, a deleted range and an overwritten tail.
func alteredTarget(base []byte) []byte {
	n := len(base)
	out := make([]byte, 0, n+4096)
	out = append(out, base[:64]...)
	out = append(out, bytes.Repeat([]byte("QINGJU-DELTA-INSERTED-BLOCK"), 128)...)
	out = append(out, base[64:n/3]...)
	out = append(out, []byte("patched payload marker")...)
	out = append(out, base[n/3:n*2/3]...)
	out = append(out, base[n*2/3+777:]...)
	copy(out[n-64:], []byte("TAIL-MARKER-2.4.3-CHANGED-BYTES-0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ"))
	return out
}

type memSample struct {
	stop chan struct{}
	done chan struct{}
	peak uint64
	mu   sync.Mutex
}

func sampleMem() *memSample {
	runtime.GC()
	m := &memSample{stop: make(chan struct{}), done: make(chan struct{})}
	go func() {
		defer close(m.done)
		var ms runtime.MemStats
		ticker := time.NewTicker(time.Millisecond)
		defer ticker.Stop()
		for {
			runtime.ReadMemStats(&ms)
			m.mu.Lock()
			if ms.HeapAlloc > m.peak {
				m.peak = ms.HeapAlloc
			}
			m.mu.Unlock()
			select {
			case <-m.stop:
				return
			case <-ticker.C:
			}
		}
	}()
	return m
}

func (m *memSample) finish() uint64 {
	close(m.stop)
	<-m.done
	return m.peak
}

func TestRoundTripRealPackages(t *testing.T) {
	for _, name := range []string{realDeb, realExe} {
		t.Run(name, func(t *testing.T) {
			base, err := os.ReadFile(releaseFile(t, name))
			if err != nil {
				t.Fatal(err)
			}
			target := alteredTarget(base)
			if bytes.Equal(base, target) {
				t.Fatal("target equals base")
			}

			genMem := sampleMem()
			start := time.Now()
			patch, err := Generate(base, target)
			genTime := time.Since(start)
			genPeak := genMem.finish()
			if err != nil {
				t.Fatal(err)
			}
			// Determinism: same input must yield identical bytes.
			again, err := Generate(base, target)
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(patch, again) {
				t.Fatal("patch generation is not deterministic")
			}

			applyMem := sampleMem()
			start = time.Now()
			restored, err := Apply(base, patch)
			applyTime := time.Since(start)
			applyPeak := applyMem.finish()
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(restored, target) {
				t.Fatal("restored target differs")
			}
			t.Logf("real package %s: base=%d target=%d patch=%d (%.2f%% of target); generate=%v apply=%v; peak heap generate=%.1fMB apply=%.1fMB",
				name, len(base), len(target), len(patch), 100*float64(len(patch))/float64(len(target)),
				genTime.Round(time.Millisecond), applyTime.Round(time.Millisecond),
				float64(genPeak)/(1<<20), float64(applyPeak)/(1<<20))
			if genTime > 20*time.Second {
				t.Errorf("generate too slow: %v", genTime)
			}
			if applyTime > 5*time.Second {
				t.Errorf("apply too slow: %v", applyTime)
			}
			if genPeak > 300<<20 || applyPeak > 300<<20 {
				t.Errorf("memory too high: generate=%d apply=%d", genPeak, applyPeak)
			}
		})
	}
}

// A rebuilt release typically shares very little raw byte content with the
// previous one. This target keeps only scattered regions of base, so the patch
// is mostly compressed literal data; verify it still rebuilds exactly.
func TestMostlyChangedRealPackage(t *testing.T) {
	for _, name := range []string{realDeb, realExe} {
		t.Run(name, func(t *testing.T) {
			base, err := os.ReadFile(releaseFile(t, name))
			if err != nil {
				t.Fatal(err)
			}
			n := len(base)
			// Keep a 4 KiB header, one 64 KiB middle slice and the last 8 KiB;
			// replace everything else with pseudo-random, incompressible bytes.
			target := make([]byte, 0, n)
			target = append(target, base[:4096]...)
			seed := uint64(0x9e3779b97f4a7c15)
			fill := func(count int) {
				for i := 0; i < count; i++ {
					seed ^= seed << 13
					seed ^= seed >> 7
					seed ^= seed << 17
					target = append(target, byte(seed))
				}
			}
			fill(n / 2)
			target = append(target, base[n/2:n/2+65536]...)
			fill(n - len(target) - 8192)
			target = append(target, base[n-8192:]...)

			genMem := sampleMem()
			start := time.Now()
			patch, err := Generate(base, target)
			genTime := time.Since(start)
			genPeak := genMem.finish()
			if err != nil {
				t.Fatal(err)
			}
			applyMem := sampleMem()
			start = time.Now()
			restored, err := Apply(base, patch)
			applyTime := time.Since(start)
			applyPeak := applyMem.finish()
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(restored, target) {
				t.Fatal("restored target differs")
			}
			t.Logf("mostly changed %s: base=%d target=%d patch=%d (%.2f%% of target); generate=%v apply=%v; peak heap generate=%.1fMB apply=%.1fMB",
				name, len(base), len(target), len(patch), 100*float64(len(patch))/float64(len(target)),
				genTime.Round(time.Millisecond), applyTime.Round(time.Millisecond),
				float64(genPeak)/(1<<20), float64(applyPeak)/(1<<20))
			if genTime > 20*time.Second {
				t.Errorf("generate too slow: %v", genTime)
			}
			if applyTime > 5*time.Second {
				t.Errorf("apply too slow: %v", applyTime)
			}
			if genPeak > 300<<20 || applyPeak > 300<<20 {
				t.Errorf("memory too high: generate=%d apply=%d", genPeak, applyPeak)
			}
		})
	}
}

func TestRoundTripBoundaries(t *testing.T) {
	payload := bytes.Repeat([]byte("0123456789abcdef"), 64)
	cases := []struct {
		name        string
		base, targe []byte
	}{
		{"empty-to-empty", nil, nil},
		{"empty-to-data", nil, payload},
		{"data-to-empty", payload, nil},
		{"identical", payload, bytes.Clone(payload)},
		{"identical-tiny", []byte("a"), []byte("a")},
		{"short-base", []byte("short"), payload},
		{"short-target", payload, []byte("short")},
		{"around-block", payload[:31], payload[:33]},
		{"same-length-change", payload, append(bytes.Clone(payload[:10]), append([]byte("XXXXXXXXXX"), payload[20:]...)...)},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			patch, err := Generate(c.base, c.targe)
			if err != nil {
				t.Fatal(err)
			}
			restored, err := Apply(c.base, patch)
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(restored, c.targe) {
				t.Fatalf("restored %d bytes, want %d", len(restored), len(c.targe))
			}
			// Empty base must be rejected when the patch needs another base.
			if len(c.base) == 0 && len(c.targe) > 0 {
				if _, err := Apply(payload, patch); err == nil {
					t.Fatal("accepted wrong base")
				}
			}
		})
	}
}

func TestRepeatedPatternRoundTrip(t *testing.T) {
	base := bytes.Repeat([]byte{0, 1, 2, 3, 4, 5, 6, 7}, 1<<15)
	target := append(bytes.Clone(base), base[:4096]...)
	target[100] = 9
	patch, err := Generate(base, target)
	if err != nil {
		t.Fatal(err)
	}
	restored, err := Apply(base, patch)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(restored, target) {
		t.Fatal("repeated pattern restore failed")
	}
}

func mustGenerate(t *testing.T, base, target []byte) []byte {
	t.Helper()
	patch, err := Generate(base, target)
	if err != nil {
		t.Fatal(err)
	}
	return patch
}

func TestCorruptPatchesRejected(t *testing.T) {
	base := bytes.Repeat([]byte("base-package-content-0123456789-"), 2000)
	target := alteredTarget(base)
	good := mustGenerate(t, base, target)

	if _, err := Apply(base, good); err != nil {
		t.Fatalf("good patch failed: %v", err)
	}
	// Locate the literal stream start (after the END op) for targeted corruptions.
	header, err := Inspect(good)
	if err != nil {
		t.Fatal(err)
	}
	if header.TargetSize != uint64(len(target)) {
		t.Fatal("header target size")
	}
	// Same-file patch has a single COPY at offset 0.
	same := mustGenerate(t, base, base)
	if len(same) < HeaderSize+18 {
		t.Fatalf("unexpected same-file patch: %d", len(same))
	}
	lit := literalStart(t, good)

	flip := func(in []byte, at int) []byte {
		out := bytes.Clone(in)
		out[at] ^= 0x40
		return out
	}
	putCopy := func(offset, length uint64) []byte {
		out := bytes.Clone(same)
		binary.LittleEndian.PutUint64(out[HeaderSize+1:HeaderSize+9], offset)
		binary.LittleEndian.PutUint64(out[HeaderSize+9:HeaderSize+17], length)
		return out
	}

	type badCase struct {
		name   string
		base   []byte
		patch  []byte
		reason string
	}
	var cases []badCase
	for _, n := range []int{0, 1, 4, 5, 9, 16, 17, 40, HeaderSize - 1} {
		cases = append(cases, badCase{"truncated-header", base, good[:n], ""})
	}
	cases = append(cases,
		badCase{"bad-magic", base, flip(good, 0), "标识"},
		badCase{"bad-format", base, func() []byte { p := bytes.Clone(good); binary.LittleEndian.PutUint16(p[5:7], 2); return p }(), "版本"},
		badCase{"bad-flags", base, func() []byte { p := bytes.Clone(good); binary.LittleEndian.PutUint16(p[7:9], 1); return p }(), "标志"},
		badCase{"bad-target-size", base, func() []byte {
			p := bytes.Clone(good)
			binary.LittleEndian.PutUint64(p[9:17], uint64(len(target))+1)
			return p
		}(), ""},
		badCase{"bad-target-hash", base, flip(good, 49), "SHA-256"},
		badCase{"bad-base-hash", base, flip(good, 17), "基线"},
		badCase{"wrong-base", append(bytes.Clone(base), 'x'), good, "基线"},
		badCase{"truncated-base", base[:len(base)-1], good, "基线"},
		badCase{"unknown-op", base, func() []byte { p := bytes.Clone(good); p[HeaderSize] = 0x7f; return p }(), "未知指令"},
		badCase{"truncated-instruction", base, good[:HeaderSize+5], ""},
		badCase{"truncated-literal-stream", base, good[:len(good)-3], ""},
		badCase{"flipped-literal-stream", base, flip(good, lit), ""},
		badCase{"flipped-literal-stream-tail", base, flip(good, lit+(len(good)-lit)/2), ""},
		badCase{"trailing-garbage", base, append(bytes.Clone(good), 1, 2, 3), "多余"},
		badCase{"copy-offset-oob", base, putCopy(uint64(len(base)), 1), "越界"},
		badCase{"copy-length-oob", base, putCopy(0, uint64(len(base))+1), "越界"},
		badCase{"copy-zero-length", base, putCopy(0, 0), "越界"},
		badCase{"copy-overflow", base, putCopy(^uint64(0), 2), "越界"},
		badCase{"copy-exceeds-target", base, putCopy(0, uint64(len(base))+10), "越界"},
	)
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Apply(c.base, c.patch)
			if err == nil {
				t.Fatal("accepted corrupt patch")
			}
			if c.reason != "" && !strings.Contains(err.Error(), c.reason) {
				t.Logf("error %q does not mention %q", err, c.reason)
			}
		})
	}
}

func TestHandcraftedInvalidStreams(t *testing.T) {
	base := []byte("0123456789abcdefghijklmnopqrstuvwxyz")
	// Target claims 3 bytes but literal stream decompresses to 4.
	header := Header{Format: Format, TargetSize: 3, BaseSHA256: sha256.Sum256(base)}
	target := []byte("abcd")
	header.TargetSHA256 = sha256.Sum256(target[:3])
	var body bytes.Buffer
	writeOp(&body, opLiteral, 3)
	body.WriteByte(opEnd)
	writeFlate(&body, target)
	patch := append(encodeHeader(header), body.Bytes()...)
	if _, err := Apply(base, patch); err == nil || !strings.Contains(err.Error(), "多余的字面量") {
		t.Fatalf("extra literal bytes accepted: %v", err)
	}

	// A literal instruction after END must be rejected.
	header = Header{Format: Format, TargetSize: 1, BaseSHA256: sha256.Sum256(base), TargetSHA256: sha256.Sum256([]byte("a"))}
	body.Reset()
	body.WriteByte(opEnd)
	body.WriteByte(opLiteral)
	var tmp [8]byte
	binary.LittleEndian.PutUint64(tmp[:], 1)
	body.Write(tmp[:])
	writeFlate(&body, []byte("a"))
	patch = append(encodeHeader(header), body.Bytes()...)
	if _, err := Apply(base, patch); err == nil {
		t.Fatal("instruction after END accepted")
	}

	// Target size smaller than what instructions emit.
	header = Header{Format: Format, TargetSize: 1, BaseSHA256: sha256.Sum256(base), TargetSHA256: sha256.Sum256(base[:2])}
	body.Reset()
	writeCopy(&body, 0, 2)
	body.WriteByte(opEnd)
	writeFlate(&body, nil)
	patch = append(encodeHeader(header), body.Bytes()...)
	if _, err := Apply(base, patch); err == nil || !strings.Contains(err.Error(), "超过目标大小") {
		t.Fatalf("oversized output accepted: %v", err)
	}
}

func literalStart(t *testing.T, patch []byte) int {
	t.Helper()
	pos := HeaderSize
	for {
		if pos >= len(patch) {
			t.Fatal("missing END op")
		}
		op := patch[pos]
		pos++
		switch op {
		case opEnd:
			if pos >= len(patch)-1 {
				t.Fatal("empty literal stream")
			}
			return pos
		case opCopy:
			pos += 16
		case opLiteral:
			pos += 8
		default:
			t.Fatal("unknown op")
		}
	}
}

func writeFlate(dst *bytes.Buffer, data []byte) {
	fw, err := flate.NewWriter(dst, flate.DefaultCompression)
	if err != nil {
		panic(err)
	}
	if _, err := fw.Write(data); err != nil {
		panic(err)
	}
	if err := fw.Close(); err != nil {
		panic(err)
	}
}

func TestApplyFileAtomic(t *testing.T) {
	dir := t.TempDir()
	base := bytes.Repeat([]byte("base-package-content-0123456789-"), 500)
	target := alteredTarget(base)
	basePath := filepath.Join(dir, "base.bin")
	targetPath := filepath.Join(dir, "target.bin")
	patchPath := filepath.Join(dir, "patch.qjpatch")
	outDir := filepath.Join(dir, "out")
	if err := os.MkdirAll(outDir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(basePath, base, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(targetPath, target, 0600); err != nil {
		t.Fatal(err)
	}
	if err := GenerateFile(basePath, targetPath, patchPath); err != nil {
		t.Fatal(err)
	}
	outPath := filepath.Join(outDir, "restored.bin")
	if err := ApplyFile(basePath, patchPath, outPath); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(outPath)
	if err != nil || !bytes.Equal(got, target) {
		t.Fatal("ApplyFile output mismatch", err)
	}
	// A failed apply must not touch an existing output or leave temp files.
	sentinel := []byte("keep-me")
	if err := os.WriteFile(outPath, sentinel, 0600); err != nil {
		t.Fatal(err)
	}
	corrupt := filepath.Join(dir, "corrupt.qjpatch")
	bad := bytes.Clone(mustGenerate(t, base, target))
	bad[len(bad)-1] ^= 1
	if err := os.WriteFile(corrupt, bad, 0600); err != nil {
		t.Fatal(err)
	}
	if err := ApplyFile(basePath, corrupt, outPath); err == nil {
		t.Fatal("corrupt patch accepted")
	}
	after, err := os.ReadFile(outPath)
	if err != nil || !bytes.Equal(after, sentinel) {
		t.Fatal("failed apply modified output", err)
	}
	entries, err := os.ReadDir(outDir)
	if err != nil || len(entries) != 1 || entries[0].Name() != "restored.bin" {
		t.Fatal("temporary files left behind", entries, err)
	}
	if err := ApplyFile(basePath, filepath.Join(dir, "missing"), outPath); err == nil {
		t.Fatal("missing patch accepted")
	}
	empty := filepath.Join(dir, "empty.qjpatch")
	if err := os.WriteFile(empty, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := ApplyFile(basePath, empty, outPath); err == nil {
		t.Fatal("empty patch accepted")
	}
}

// TestRealChain is the opt-in end-to-end check against a real rebuilt package.
// It is skipped unless QINGJU_CHAIN_BASE, QINGJU_CHAIN_TARGET and
// QINGJU_CHAIN_PATCH are set; QINGJU_CHAIN_OUT optionally names the restored file.
func TestRealChain(t *testing.T) {
	basePath := os.Getenv("QINGJU_CHAIN_BASE")
	targetPath := os.Getenv("QINGJU_CHAIN_TARGET")
	patchPath := os.Getenv("QINGJU_CHAIN_PATCH")
	if basePath == "" || targetPath == "" || patchPath == "" {
		t.Skip("set QINGJU_CHAIN_BASE, QINGJU_CHAIN_TARGET and QINGJU_CHAIN_PATCH")
	}
	outPath := os.Getenv("QINGJU_CHAIN_OUT")
	if outPath == "" {
		outPath = filepath.Join(t.TempDir(), "restored")
	}
	base, err := os.ReadFile(basePath)
	if err != nil {
		t.Fatal(err)
	}
	target, err := os.ReadFile(targetPath)
	if err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	if err := ApplyFile(basePath, patchPath, outPath); err != nil {
		t.Fatal(err)
	}
	elapsed := time.Since(start)
	got, err := os.ReadFile(outPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, target) {
		t.Fatal("restored target differs from real package")
	}
	patchInfo, err := os.Stat(patchPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("real chain: base=%d target=%d patch=%d (%.2f%% of target), apply=%v",
		len(base), len(target), patchInfo.Size(), 100*float64(patchInfo.Size())/float64(len(target)), elapsed.Round(time.Millisecond))
}
