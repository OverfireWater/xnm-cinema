//go:build windows && qingju_shelltest

// Built only by the disposable Wine installer test. Ask the Windows shell
// itself to resolve each .lnk instead of searching for embedded path strings.
package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

type object struct{ table *[24]uintptr }

func check(hr uintptr) {
	if int32(hr) < 0 {
		panic(fmt.Sprintf("HRESULT 0x%x", uint32(hr)))
	}
}

// Keep converted pointers alive and stable until the COM call returns.
//
//go:uintptrescapes
func (o *object) call(index int, args ...uintptr) {
	hr, _, _ := syscall.SyscallN(o.table[index], append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)...)
	check(hr)
}
func guid(s string) *windows.GUID {
	g, err := windows.GUIDFromString(s)
	if err != nil {
		panic(err)
	}
	return &g
}
func link(file, target, icon string) {
	class := guid("{00021401-0000-0000-C000-000000000046}")
	iid := guid("{000214F9-0000-0000-C000-000000000046}") // IShellLinkW
	var shell, store *object
	hr, _, _ := syscall.NewLazyDLL("ole32.dll").NewProc("CoCreateInstance").Call(uintptr(unsafe.Pointer(class)), 0, 1, uintptr(unsafe.Pointer(iid)), uintptr(unsafe.Pointer(&shell)))
	check(hr)
	defer shell.call(2)
	persist := guid("{0000010B-0000-0000-C000-000000000046}")
	shell.call(0, uintptr(unsafe.Pointer(persist)), uintptr(unsafe.Pointer(&store)))
	defer store.call(2)
	name, err := windows.UTF16PtrFromString(file)
	if err != nil {
		panic(err)
	}
	store.call(5, uintptr(unsafe.Pointer(name)), 0) // IPersistFile.Load
	var dest, location [1024]uint16
	var index int32 = -1
	shell.call(3, uintptr(unsafe.Pointer(&dest[0])), uintptr(len(dest)), 0, 0)
	shell.call(16, uintptr(unsafe.Pointer(&location[0])), uintptr(len(location)), uintptr(unsafe.Pointer(&index)))
	got, source := windows.UTF16ToString(dest[:]), windows.UTF16ToString(location[:])
	fmt.Printf("%s -> %s icon=%s,%d\n", file, got, source, index)
	if !strings.EqualFold(target, got) || !strings.EqualFold(icon, source) || index != 0 {
		panic("unexpected link properties")
	}
	for _, s := range []string{got, source} {
		if _, err := os.Stat(s); err != nil {
			panic(err)
		}
	}
	runtime.KeepAlive(name)
}
func main() {
	runtime.LockOSThread()
	setup, dir := os.Args[1], os.Args[2]
	cmd := exec.Command(setup)
	// NSIS expects an unquoted, final /D= switch, even for spaces.
	cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: `"` + setup + `" /S /D=` + dir}
	if err := cmd.Run(); err != nil {
		panic(err)
	}
	ole := syscall.NewLazyDLL("ole32.dll")
	hr, _, _ := ole.NewProc("CoInitializeEx").Call(0, 2)
	check(hr)
	defer ole.NewProc("CoUninitialize").Call()
	icon := filepath.Join(dir, "qingju.ico")
	// Wine Explorer can draw generic file icons in its detail view. Ask the
	// shell to actually extract both large and small icons for each binary.
	extract := syscall.NewLazyDLL("shell32.dll").NewProc("ExtractIconExW")
	destroy := syscall.NewLazyDLL("user32.dll").NewProc("DestroyIcon")
	for _, path := range []string{icon, filepath.Join(dir, "QingJu.exe"), filepath.Join(dir, "Updater.exe"), filepath.Join(dir, "Uninstall.exe")} {
		var large, small uintptr
		name, err := windows.UTF16PtrFromString(path)
		if err != nil {
			panic(err)
		}
		count, _, _ := extract.Call(uintptr(unsafe.Pointer(name)), 0, uintptr(unsafe.Pointer(&large)), uintptr(unsafe.Pointer(&small)), 1)
		if count == 0 || large == 0 || small == 0 {
			panic("missing shell icon: " + path)
		}
		destroy.Call(large)
		destroy.Call(small)
		fmt.Println("PASS ExtractIconExW", path)
	}
	desktop, err := windows.KnownFolderPath(windows.FOLDERID_Desktop, 0)
	if err != nil {
		panic(err)
	}
	programs, err := windows.KnownFolderPath(windows.FOLDERID_Programs, 0)
	if err != nil {
		panic(err)
	}
	link(filepath.Join(desktop, "青橘放映室.lnk"), filepath.Join(dir, "QingJu.exe"), icon)
	link(filepath.Join(programs, "青橘放映室.lnk"), filepath.Join(dir, "QingJu.exe"), icon)
	link(filepath.Join(programs, "卸载青橘放映室.lnk"), filepath.Join(dir, "Uninstall.exe"), icon)
	k, err := registry.OpenKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Uninstall\QingJu`, registry.QUERY_VALUE)
	if err != nil {
		panic(err)
	}
	defer k.Close()
	for key, want := range map[string]string{"DisplayIcon": icon, "InstallLocation": dir, "DisplayVersion": os.Args[3], "UninstallString": `"` + filepath.Join(dir, "Uninstall.exe") + `"`} {
		got, _, err := k.GetStringValue(key)
		if err != nil || got != want {
			panic(fmt.Sprintf("%s = %q, %v", key, got, err))
		}
		fmt.Println(key, got)
	}
}
