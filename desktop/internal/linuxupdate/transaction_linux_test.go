package linuxupdate

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTransaction(t *testing.T) {
	old := deb{"backup.deb", "2.4.1-1"}
	next := deb{"new.deb", "2.4.2-1"}
	failure := errors.New("failed")
	for _, tc := range []struct {
		mode, expected, sequence string
	}{
		{"success", "", "upgrade ready"},
		{"cancel", "授权未通过或已取消，仍使用 2.4.1-1", "upgrade restart"},
		{"no-change", "更新未完成，仍使用", "upgrade restart"},
		{"failed-install", "已回滚至 2.4.1-1", "upgrade downgrade restart"},
		{"failed-unpack", "已恢复至 2.4.1-1", "upgrade downgrade restart"},
		{"unconfigured", "已回滚至 2.4.1-1", "upgrade downgrade restart"},
		{"timeout", "新版窗口未就绪，已回滚至", "upgrade ready downgrade restart"},
		{"refuse-downgrade", "恢复授权未通过", "upgrade ready downgrade restart"},
		{"refuse-helper", "恢复授权未通过", "upgrade ready downgrade helper restart"},
		{"unsupported", "已回滚至", "upgrade ready downgrade helper restart"},
		{"skipped-downgrade", "已回滚至", "upgrade ready downgrade helper restart"},
		{"no-recovery", "自动恢复失败", "upgrade ready downgrade helper restart"},
		{"external-update", "状态已变化", "upgrade ready restart"},
	} {
		t.Run(tc.mode, func(t *testing.T) {
			version, configured := old.version, true
			var result string
			var calls []string
			tx := transaction{
				query: func() (string, bool, error) { return version, configured, nil },
				install: func(path string, downgrade bool) error {
					if downgrade {
						calls = append(calls, "downgrade")
						if path != old.path {
							t.Fatal(path)
						}
						switch tc.mode {
						case "refuse-downgrade":
							return errDenied
						case "unsupported", "refuse-helper", "no-recovery":
							return errUnsupported
						case "skipped-downgrade":
							return nil
						}
						version, configured = old.version, true
						return nil
					}
					calls = append(calls, "upgrade")
					if path != next.path {
						t.Fatal(path)
					}
					if tc.mode == "cancel" {
						return errDenied
					}
					if tc.mode == "no-change" {
						return failure
					}
					if tc.mode == "failed-unpack" {
						configured = false
						return failure
					}
					version, configured = next.version, tc.mode != "unconfigured"
					if tc.mode == "failed-install" {
						return failure
					}
					return nil
				},
				health: func(pkg deb) error {
					calls = append(calls, "ready")
					if pkg != next {
						t.Fatal(pkg)
					}
					if tc.mode == "success" {
						return nil
					}
					if tc.mode == "external-update" {
						version = "2.4.3-1"
					}
					return failure
				},
				recover: func(pkg deb) error {
					calls = append(calls, "helper")
					if pkg != old {
						t.Fatal(pkg)
					}
					if tc.mode == "refuse-helper" {
						return errDenied
					}
					if tc.mode != "no-recovery" {
						version = old.version
					}
					return nil
				},
				restart: func(message string) error { calls = append(calls, "restart"); result = message; return nil },
			}
			if err := tx.apply(old, next); err != nil {
				t.Fatal(err)
			}
			if strings.Join(calls, " ") != tc.sequence || !strings.Contains(result, tc.expected) || (strings.Contains(result, "已回滚") && version != old.version) {
				t.Fatalf("%s %q, version %s", calls, result, version)
			}
		})
	}
}

func TestReadyChild(t *testing.T) {
	if os.Getenv("QINGJU_READY_TEST_CHILD") != "1" {
		return
	}
	Ready()
	if got := Status(); got != "已更新至 2.4.2-1" {
		t.Fatal(got)
	}
	if err := os.WriteFile(os.Getenv("XDG_CONFIG_HOME")+"/consumed", []byte("ok"), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestHealth(t *testing.T) {
	work, err := os.MkdirTemp("/tmp", "qingju-update-")
	if err != nil {
		t.Fatal(err)
	}
	defer os.RemoveAll(work)
	t.Setenv("XDG_CONFIG_HOME", work)
	dir, err := stateDir()
	if err != nil {
		t.Fatal(err)
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if Status() != "" {
		t.Fatal("unexpected history")
	}
	socket := filepath.Join(work, "ready.sock")
	if err := startUI(exec.Command("/bin/false"), socket, "bad", time.Second); err == nil {
		t.Fatal("premature exit accepted")
	}
	if err := startUI(exec.Command("/bin/sleep", "20"), socket, "bad", 100*time.Millisecond); err == nil {
		t.Fatal("timeout accepted")
	}
	if Status() != "" {
		t.Fatal("reported success before UI readiness")
	}
	t.Setenv("QINGJU_READY_TEST_CHILD", "1")
	cmd := exec.Command(os.Args[0], "-test.run=^TestReadyChild$")
	if err := startUI(cmd, socket, "2.4.2-1", 3*time.Second); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		if _, err := os.Stat(filepath.Join(work, "consumed")); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("missing UI acknowledgement")
		}
		time.Sleep(time.Millisecond * 10)
	}
	if Status() != "" {
		t.Fatal("result repeated on next launch")
	}
}

func TestRecoveryScope(t *testing.T) {
	now := time.Now()
	record := []byte(fmt.Sprintf("2.4.1-1 2.4.2-1 12:34 %d\n", now.Unix()))
	if v, err := previousVersion(record, "2.4.2-1", "12:34", now); err != nil || v != "2.4.1-1" {
		t.Fatalf("%s %v", v, err)
	}
	for _, args := range []struct {
		current, identity string
		when              time.Time
	}{
		{"2.4.3-1", "12:34", now}, {"2.4.2-1", "12:35", now}, {"2.4.2-1", "12:34", now.Add(21 * time.Minute)},
	} {
		if _, err := previousVersion(record, args.current, args.identity, args.when); err == nil {
			t.Fatal("accepted unrelated recovery")
		}
	}
	if _, err := receiveBundle(bytes.NewReader(bytes.Repeat([]byte{255}, 8)), t.TempDir(), "2.4.1-1"); err == nil {
		t.Fatal("invalid size accepted")
	}
	t.Setenv("PKEXEC_UID", "")
	if err := Run([]string{"--restore"}); err == nil {
		t.Fatal("unprivileged helper accepted")
	}
}

// Set QINGJU_TEST_BUNDLE to an isolated signed package and compile with the
// corresponding qingju_testkey to test the same stream consumed by pkexec.
func TestSignedRecoveryBundle(t *testing.T) {
	dir := os.Getenv("QINGJU_TEST_BUNDLE")
	if dir == "" {
		t.Skip("requires isolated signed DEB")
	}
	work := filepath.Join(t.TempDir(), "snapshot")
	_, err := snapshot(dir, work)
	if err != nil {
		t.Fatal(err)
	}
	pkg, err := verified(work)
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	if err = sendBundle(&buf, pkg); err != nil {
		t.Fatal(err)
	}
	if _, err = receiveBundle(bytes.NewReader(buf.Bytes()), t.TempDir(), pkg.version); err != nil {
		t.Fatal(err)
	}
	if _, err = receiveBundle(bytes.NewReader(buf.Bytes()), t.TempDir(), "1.0.0-1"); err == nil {
		t.Fatal("wrong version accepted")
	}
	buf.Bytes()[buf.Len()-1] ^= 1
	if _, err = receiveBundle(&buf, t.TempDir(), pkg.version); err == nil {
		t.Fatal("tampered DEB accepted")
	}
}
