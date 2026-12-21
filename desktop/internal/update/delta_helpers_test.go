package update

import (
	"strings"
	"testing"
)

func TestDeltaFileName(t *testing.T) {
	if got := DeltaFileName("windows", "2.4.2", "2.4.3"); got != "qingju_2.4.2_to_2.4.3_x64.qjpatch" {
		t.Fatal(got)
	}
	if got := DeltaFileName("linux", "2.4.2-1", "2.4.3-1"); got != "qingju_2.4.2-1_to_2.4.3-1_amd64.qjpatch" {
		t.Fatal(got)
	}
}

func TestPackageVersion(t *testing.T) {
	for _, tc := range []struct {
		name, platform, version string
	}{
		{"qingju_2.4.3_windows_x64_setup.exe", "windows", "2.4.3"},
		{"qingju_2.4.3-1_amd64.deb", "linux", "2.4.3-1"},
		{"/some/dir/qingju_2.4.3-2_amd64.deb", "linux", "2.4.3-2"},
	} {
		p, v, err := PackageVersion(tc.name)
		if err != nil || p != tc.platform || v != tc.version {
			t.Errorf("%s: got %q %q %v", tc.name, p, v, err)
		}
	}
	for _, bad := range []string{
		"", "qingju_2.4.3_amd64.deb", "qingju_2.4.3-0_amd64.deb", "qingju_2.4.3-1_windows_x64_setup.exe",
		"qingju_2.4.3_windows_x64_setup.exe.bak", "qingju_02.4.3_windows_x64_setup.exe",
		"qingju_2.4_windows_x64_setup.exe", "qingju_2.4.3-1_arm64.deb", "qingju_2.4.3-1-2_amd64.deb",
		"other_2.4.3-1_amd64.deb", "qingju_.deb", "qingju_.exe",
	} {
		if _, _, err := PackageVersion(bad); err == nil {
			t.Errorf("accepted %q", bad)
		}
	}
}

func TestCompareVersions(t *testing.T) {
	for _, tc := range []struct {
		platform, a, b string
		want           int
	}{
		{"windows", "2.4.2", "2.4.3", -1},
		{"windows", "2.4.3", "2.4.3", 0},
		{"windows", "2.4.10", "2.4.9", 1},
		{"linux", "2.4.2-1", "2.4.2-2", -1},
		{"linux", "2.4.2-10", "2.4.2-9", 1},
		{"linux", "2.4.3-1", "2.4.2-9", 1},
	} {
		got, err := CompareVersions(tc.platform, tc.a, tc.b)
		if err != nil || got != tc.want {
			t.Errorf("%s %s vs %s: got %d, %v", tc.platform, tc.a, tc.b, got, err)
		}
	}
	if _, err := CompareVersions("windows", "2.4.2-1", "2.4.3"); err == nil {
		t.Error("accepted windows revision")
	}
	if _, err := CompareVersions("linux", "2.4.2-0", "2.4.3-1"); err == nil {
		t.Error("accepted linux revision 0")
	}
	if _, err := CompareVersions("android", "2.4.2", "2.4.3"); err == nil {
		t.Error("accepted unknown platform")
	}
}

func TestParseDeltaName(t *testing.T) {
	from, to, arch, ok := parseDeltaName("qingju_2.4.2-1_to_2.4.3-1_amd64.qjpatch")
	if !ok || from != "2.4.2-1" || to != "2.4.3-1" || arch != "amd64" {
		t.Fatal(from, to, arch, ok)
	}
	for _, bad := range []string{
		"qingju_2.4.2_to_2.4.3.qjpatch", "qingju_2.4.2_to_2.4.3_arm.qjpatch", "qingju__to_2.4.3_x64.qjpatch",
		"qingju_2.4.2_to__x64.qjpatch", "2.4.2_to_2.4.3_x64.qjpatch", "qingju_2.4.2_to_2.4.3_x64.qjpatch.bak",
	} {
		if _, _, _, ok := parseDeltaName(bad); ok {
			t.Errorf("accepted %q", bad)
		}
	}
	if !strings.HasPrefix(DeltaFileName("windows", "2.4.2", "2.4.3"), "qingju_") {
		t.Fatal("prefix")
	}
}
