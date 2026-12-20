package main

import "unsafe"

var (
	monitorFromWindow  = user32.NewProc("MonitorFromWindow")
	getMonitorInfo     = user32.NewProc("GetMonitorInfoW")
	getWindowPlacement = user32.NewProc("GetWindowPlacement")
	setWindowPlacement = user32.NewProc("SetWindowPlacement")
	getWindowLong      = user32.NewProc("GetWindowLongW")
	setWindowLong      = user32.NewProc("SetWindowLongW")
	showWindow         = user32.NewProc("ShowWindow")
)

type windowPlacement struct {
	Length, Flags, ShowCmd uint32
	Min, Max               [2]int32
	Normal                 [4]int32
}

type monitorInfo struct {
	Size          uint32
	Monitor, Work [4]int32
	Flags         uint32
}

// WebView2's DOM fullscreen only covers the client area. Save the native
// placement (including the pre-maximize rect) before changing the HWND frame.
type windowFullscreen struct {
	active    bool
	placement windowPlacement
	style     uintptr
}

const (
	gwlStyle     = ^uintptr(15) // GWL_STYLE (-16)
	frameStyle   = 0x00cf0000   // WS_OVERLAPPEDWINDOW
	frameChanged = 0x0020
)

func (f *windowFullscreen) set(hwnd uintptr, enter bool) bool {
	if f.active == enter {
		return true
	}
	if !enter {
		if ok, _, _ := setWindowLong.Call(hwnd, gwlStyle, f.style); ok == 0 {
			return false
		}
		ok, _, _ := setWindowPlacement.Call(hwnd, uintptr(unsafe.Pointer(&f.placement)))
		// SWP_NOSIZE | SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE
		updated, _, _ := setWindowPos.Call(hwnd, 0, 0, 0, 0, 0, frameChanged|0x17)
		f.active = ok == 0 || updated == 0
		return !f.active
	}
	monitor, _, _ := monitorFromWindow.Call(hwnd, 2) // MONITOR_DEFAULTTONEAREST
	var info monitorInfo
	info.Size = uint32(unsafe.Sizeof(info))
	if ok, _, _ := getMonitorInfo.Call(monitor, uintptr(unsafe.Pointer(&info))); ok == 0 {
		return false
	}
	f.placement.Length = uint32(unsafe.Sizeof(f.placement))
	if ok, _, _ := getWindowPlacement.Call(hwnd, uintptr(unsafe.Pointer(&f.placement))); ok == 0 {
		return false
	}
	if f.placement.ShowCmd == 3 {
		showWindow.Call(hwnd, 9)
	} // SW_RESTORE before removing the frame
	f.style, _, _ = getWindowLong.Call(hwnd, gwlStyle)
	if ok, _, _ := setWindowLong.Call(hwnd, gwlStyle, f.style&^frameStyle); ok == 0 {
		setWindowPlacement.Call(hwnd, uintptr(unsafe.Pointer(&f.placement)))
		return false
	}
	f.active = true
	// rcMonitor includes the taskbar. Do not force always-on-top across Alt+Tab.
	r := info.Monitor
	ok, _, _ := setWindowPos.Call(hwnd, 0, uintptr(r[0]), uintptr(r[1]), uintptr(r[2]-r[0]), uintptr(r[3]-r[1]), frameChanged)
	if ok == 0 {
		f.set(hwnd, false)
		return false
	}
	return true
}
