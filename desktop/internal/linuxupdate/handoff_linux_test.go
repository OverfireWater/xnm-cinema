//go:build qingju_testkey

package linuxupdate

import (
	"os"
	"testing"
)

// The isolated root test starts this executable as an unprivileged sidecar.
// Its shell parent stands in for GTK and exits after the sidecar returns.
func TestIsolatedHandoff(t *testing.T) {
	if os.Getenv("QINGJU_TEST_HANDOFF") != "isolated" {
		t.Skip("run via packaging/linux/test-root.sh")
	}
	if os.Getuid() == 0 || os.Getenv("DBUS_SYSTEM_BUS_ADDRESS") != "unix:path=/run/no-system-bus" {
		t.Fatal("expected unprivileged isolated root")
	}
	if err := Launch("/bundles/new", "/bundles/old"); err != nil {
		t.Fatal(err)
	}
	if err := Launch("/bundles/new", "/bundles/old"); err == nil {
		t.Fatal("duplicate launch accepted")
	}
}
