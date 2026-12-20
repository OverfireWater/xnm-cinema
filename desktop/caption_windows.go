package main

import (
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"fmt"
	"unsafe"

	webview "github.com/jchv/go-webview2"
	"golang.org/x/sys/windows"
)

//go:embed windows/caption.js
var captionScript string

var (
	user32         = windows.NewLazySystemDLL("user32.dll")
	commonControls = windows.NewLazySystemDLL("comctl32.dll")
	setSubclass    = commonControls.NewProc("SetWindowSubclass")
	defSubclass    = commonControls.NewProc("DefSubclassProc")
	removeSubclass = commonControls.NewProc("RemoveWindowSubclass")
	setWindowPos   = user32.NewProc("SetWindowPos")
	postMessage    = user32.NewProc("PostMessageW")
	getCursorPos   = user32.NewProc("GetCursorPos")
	isZoomed       = user32.NewProc("IsZoomed")
	releaseCapture = user32.NewProc("ReleaseCapture")
	getAsyncKey    = user32.NewProc("GetAsyncKeyState")
	dwmAttribute   = windows.NewLazySystemDLL("dwmapi.dll").NewProc("DwmSetWindowAttribute")
)

// Keep WS_OVERLAPPEDWINDOW, its system menu and the resize frame. Only reclaim
// the caption area. Windows supplies the maximized work-area insets on each DPI.
func captionFrame(hwnd, msg, wp, lp, id, data uintptr) uintptr {
	const wmNCCalcSize = 0x0083
	if msg == wmNCCalcSize && wp != 0 && lp != 0 {
		// The first RECT is the proposed window rect on input, client rect on output.
		var proposed [4]int32
		copyRect.Call(uintptr(unsafe.Pointer(&proposed)), lp)
		defSubclass.Call(hwnd, msg, wp, lp)
		var client [4]int32
		copyRect.Call(uintptr(unsafe.Pointer(&client)), lp)
		client[1] = proposed[1]
		if zoomed, _, _ := isZoomed.Call(hwnd); zoomed != 0 {
			client[1] += client[0] - proposed[0]
		}
		copyRect.Call(lp, uintptr(unsafe.Pointer(&client)))
		return 0
	}
	result, _, _ := defSubclass.Call(hwnd, msg, wp, lp)
	return result
}

var copyRect = user32.NewProc("CopyRect")

func configureCaption(win webview.WebView, origin string) {
	hwnd := uintptr(win.Window())
	// Use a white native caption during startup and if the page cannot load.
	// DWM caption color alone cannot add history controls or the two edge tints.
	setDWM := func(attribute uintptr, color uint32) {
		if dwmAttribute.Find() == nil {
			dwmAttribute.Call(hwnd, attribute, uintptr(unsafe.Pointer(&color)), 4)
		}
	}
	setDWM(35, 0xffffff) // DWMWA_CAPTION_COLOR
	setDWM(36, 0x816553) // DWMWA_TEXT_COLOR (COLORREF)
	if setSubclass.Find() != nil || defSubclass.Find() != nil || removeSubclass.Find() != nil {
		return
	}
	proc := windows.NewCallback(captionFrame)
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return
	}
	key := hex.EncodeToString(nonce[:])
	installed := false
	var screen windowFullscreen
	resizeFrame := func() {
		const frameChanged = 0x0020 | 0x0001 | 0x0002 | 0x0004 | 0x0010
		setWindowPos.Call(hwnd, 0, 0, 0, 0, 0, frameChanged)
	}
	// A navigation outside the local origin never receives the per-window key.
	if err := win.Bind("__qingjuCaption", func(token, action string) bool {
		if token != key {
			return false
		}
		zoomed, _, _ := isZoomed.Call(hwnd)
		switch action {
		case "attach":
			if !installed {
				ok, _, _ := setSubclass.Call(hwnd, proc, 1, 0)
				if ok == 0 {
					return false
				}
				installed = true
				setDWM(33, 2)          // DWMWCP_ROUND, ignored on older Windows
				setDWM(34, 0xfffffffe) // DWMWA_COLOR_NONE
				resizeFrame()
			}
			return true
		case "enter-fullscreen":
			if !installed || !screen.set(hwnd, true) {
				return false
			}
			setDWM(33, 1) // DWMWCP_DONOTROUND
		case "leave-fullscreen":
			if !screen.set(hwnd, false) {
				return false
			}
			setDWM(33, 2)
		case "detach":
			screen.set(hwnd, false)
			if installed {
				removeSubclass.Call(hwnd, proc, 1)
				installed = false
				resizeFrame()
			}
		case "zoomed":
			return zoomed != 0
		case "minimize":
			postMessage.Call(hwnd, 0x0112, 0xf020, 0) // WM_SYSCOMMAND / SC_MINIMIZE
		case "maximize":
			cmd := uintptr(0xf030) // SC_MAXIMIZE
			if zoomed != 0 {
				cmd = 0xf120
			} // SC_RESTORE
			postMessage.Call(hwnd, 0x0112, cmd, 0)
		case "close":
			postMessage.Call(hwnd, 0x0010, 0, 0) // WM_CLOSE
		case "drag", "resize-top", "menu":
			var cursor [2]int32
			getCursorPos.Call(uintptr(unsafe.Pointer(&cursor)))
			point := uintptr(uint16(cursor[0])) | uintptr(uint16(cursor[1]))<<16
			if action == "menu" {
				postMessage.Call(hwnd, 0x00a5, 2, point) // WM_NCRBUTTONUP / HTCAPTION
				break
			}
			if down, _, _ := getAsyncKey.Call(1); down&0x8000 == 0 {
				return false
			}
			hit := uintptr(2) // HTCAPTION
			if action == "resize-top" && zoomed == 0 {
				hit = 12
			} // HTTOP
			releaseCapture.Call()
			postMessage.Call(hwnd, 0x00a1, hit, point) // WM_NCLBUTTONDOWN
		default:
			return false
		}
		return true
	}); err != nil {
		return
	}
	win.Init(fmt.Sprintf("if (self === top && location.origin === %q) { (%s)(%q); }", origin, captionScript, key))
}
