package linuxupdate

import (
	"bufio"
	"context"
	"errors"
	"os/exec"
	"testing"
	"time"

	"github.com/godbus/dbus/v5"
)

const mockPath dbus.ObjectPath = "/org/freedesktop/PackageKit/transactions/test_1"

type mockPK struct {
	bus       *dbus.Conn
	mode      string
	downgrade bool
}

func (m mockPK) CreateTransaction() (dbus.ObjectPath, *dbus.Error) { return mockPath, nil }
func (m mockPK) SetHints(hints []string) *dbus.Error {
	if len(hints) != 1 || hints[0] != "interactive=true" {
		return dbus.NewError("test.InvalidHints", nil)
	}
	return nil
}
func (m mockPK) InstallFiles(msg dbus.Message, flags uint64, files []string) *dbus.Error {
	if msg.Flags&dbus.FlagAllowInteractiveAuthorization == 0 || len(files) != 1 || files[0] != "/test.deb" || (m.downgrade && flags != 64) || (!m.downgrade && flags != 0) {
		return dbus.NewError("test.InvalidInstall", nil)
	}
	var exit uint32 = 1
	var code uint32
	switch m.mode {
	case "denied":
		code, exit = 48, 2
	case "cancelled":
		exit = 3
	case "policy":
		return dbus.NewError(service+".Transaction.RefusedByPolicy", []any{"denied"})
	case "unsupported":
		code, exit = 3, 2
	case "failure":
		code, exit = 58, 2
	case "timeout":
		return nil
	}
	if code != 0 {
		_ = m.bus.Emit(mockPath, transactionInterface+".ErrorCode", code, "test")
	}
	_ = m.bus.Emit(mockPath, transactionInterface+".Finished", exit, uint32(42))
	return nil
}

func TestPackageKitPrivateBus(t *testing.T) {
	if _, err := exec.LookPath("dbus-daemon"); err != nil {
		t.Skip("requires dbus-daemon")
	}
	cmd := exec.Command("dbus-daemon", "--session", "--nofork", "--print-address=1")
	pipe, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cmd.Process.Kill(); _ = cmd.Wait() }()
	s := bufio.NewScanner(pipe)
	if !s.Scan() {
		t.Fatal("missing private bus address")
	}
	addr := s.Text()
	server, err := dbus.Connect(addr)
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	if _, err = server.RequestName(service, dbus.NameFlagDoNotQueue); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		mode      string
		downgrade bool
		want      error
	}{
		{"success", false, nil},
		{"rollback", true, nil},
		{"denied", true, errDenied},
		{"cancelled", false, errDenied},
		{"policy", false, errDenied},
		{"unsupported", true, errUnsupported},
		{"failure", true, errors.New("系统安装错误 58")},
		{"timeout", false, context.DeadlineExceeded},
	} {
		t.Run(tc.mode, func(t *testing.T) {
			m := mockPK{server, tc.mode, tc.downgrade}
			if err := server.Export(m, "/org/freedesktop/PackageKit", service); err != nil {
				t.Fatal(err)
			}
			if err := server.Export(m, mockPath, transactionInterface); err != nil {
				t.Fatal(err)
			}
			client, err := dbus.Connect(addr)
			if err != nil {
				t.Fatal(err)
			}
			defer client.Close()
			timeout := 3 * time.Second
			if tc.mode == "timeout" {
				timeout = 150 * time.Millisecond
			}
			ctx, cancel := context.WithTimeout(t.Context(), timeout)
			defer cancel()
			var flags uint64
			if tc.downgrade {
				flags = allowDowngrade
			}
			err = installFiles(ctx, client, "/test.deb", flags)
			if !errors.Is(err, tc.want) && (tc.want == nil || err == nil || err.Error() != tc.want.Error()) {
				t.Fatalf("got %v, want %v", err, tc.want)
			}
		})
	}
}
