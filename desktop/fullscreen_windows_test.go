package main

import (
	"runtime"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Run on an interactive desktop. Use an actual HWND without a WebView2 dependency.
func TestFullscreenRoundTrip(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	class, _ := windows.UTF16PtrFromString("STATIC")
	hwnd, _, err := user32.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(class)), 0,
		frameStyle|0x10000000, 64, 75, 720, 410, 0, 0, 0, 0)
	if hwnd == 0 {
		t.Fatal(err)
	}
	defer user32.NewProc("DestroyWindow").Call(hwnd)
	if ok, _, err := setSubclass.Call(hwnd, windows.NewCallback(captionFrame), 1, 0); ok == 0 {
		t.Fatal(err)
	}
	defer removeSubclass.Call(hwnd, windows.NewCallback(captionFrame), 1)
	var f windowFullscreen
	var mi monitorInfo
	mi.Size = uint32(unsafe.Sizeof(mi))
	monitor, _, _ := monitorFromWindow.Call(hwnd, 2)
	if ok, _, err := getMonitorInfo.Call(monitor, uintptr(unsafe.Pointer(&mi))); ok == 0 {
		t.Fatal(err)
	}
	bounds := func(method string) (r [4]int32) {
		if ok, _, err := user32.NewProc(method).Call(hwnd, uintptr(unsafe.Pointer(&r))); ok == 0 {
			t.Fatal(err)
		}
		return
	}
	for _, cmd := range []uintptr{9, 3, 9} {
		showWindow.Call(hwnd, cmd)
		before := bounds("GetWindowRect")
		if !f.set(hwnd, true) || !f.set(hwnd, true) {
			t.Fatal("enter")
		}
		style, _, _ := getWindowLong.Call(hwnd, gwlStyle)
		m := mi.Monitor
		client := bounds("GetClientRect")
		if style&frameStyle != 0 || bounds("GetWindowRect") != m || client != [4]int32{0, 0, m[2] - m[0], m[3] - m[1]} {
			t.Fatalf("monitor %v, window %v, client %v, style %x", m, bounds("GetWindowRect"), client, style)
		}
		if !f.set(hwnd, false) || !f.set(hwnd, false) {
			t.Fatal("leave")
		}
		zoomed, _, _ := isZoomed.Call(hwnd)
		if (zoomed != 0) != (cmd == 3) || bounds("GetWindowRect") != before {
			t.Fatalf("restore: %v -> %v, zoomed=%v", before, bounds("GetWindowRect"), zoomed)
		}
		t.Logf("round trip: %v -> %v -> %v", before, m, bounds("GetWindowRect"))
	}
}
