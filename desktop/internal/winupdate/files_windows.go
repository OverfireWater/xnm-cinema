// Package winupdate owns Windows installer handoff and recovery. It never
// downloads files or receives installation paths from the web frontend.
package winupdate

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const uninstallKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\QingJu`
const pending = "pending.json"
const result = "result.txt"

// Only files owned by setup may be overwritten during rollback. Keep WebView2
// profiles and unrelated user files outside this list, even for custom installs.
var managed = []string{"QingJu.exe", "Updater.exe", "Uninstall.exe", "qingju.ico", "LICENSE"}
var stringsOwned = []string{"DisplayVersion", "DisplayName", "InstallLocation", "DisplayIcon", "UninstallString", "QuietUninstallString"}
var numbersOwned = []string{"NoModify", "NoRepair"}

type transaction struct {
	ID, Install, From, To, Phase string
	Files                        []string // digest in managed/shortcut order, empty if originally absent
	Text                         map[string]string
	Numbers                      map[string]uint32
}

func directory() (string, error) {
	root, err := windows.KnownFolderPath(windows.FOLDERID_LocalAppData, 0)
	if err != nil {
		return "", err
	}
	dir := filepath.Join(root, "QingJu", "windows-update")
	return dir, os.MkdirAll(dir, 0700)
}

func (t *transaction) work(root string) string { return filepath.Join(root, "txn-"+t.ID) }

func lock(path string) (*os.File, error) {
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	h, err := windows.CreateFile(name, windows.GENERIC_WRITE, 0, nil, windows.OPEN_ALWAYS, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(h), path), nil
}

func replace(src, dst string) error {
	a, e := windows.UTF16PtrFromString(src)
	if e != nil {
		return e
	}
	b, e := windows.UTF16PtrFromString(dst)
	if e != nil {
		return e
	}
	return windows.MoveFileEx(a, b, windows.MOVEFILE_REPLACE_EXISTING|windows.MOVEFILE_WRITE_THROUGH)
}

// Commit only complete files, keeping the previous copy readable after a crash.
func atomicWrite(dst string, src io.Reader, expected string) error {
	f, err := os.CreateTemp(filepath.Dir(dst), ".qingju-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(f, h), src)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if expected != "" && hex.EncodeToString(h.Sum(nil)) != expected {
		return errors.New("恢复文件校验失败")
	}
	return replace(f.Name(), dst)
}

func copyFile(src, dst, expected string) error {
	info, err := os.Lstat(src)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("无效的更新文件 %s", filepath.Base(src))
	}
	if info.Size() == 0 {
		return fmt.Errorf("更新文件为空 %s", filepath.Base(src))
	}
	f, err := os.Open(src)
	if err != nil {
		return err
	}
	defer f.Close()
	return atomicWrite(dst, f, expected)
}

func digest(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	h := sha256.New()
	if _, err = io.Copy(h, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func (t *transaction) save(root, phase string) error {
	t.Phase = phase
	b, err := json.Marshal(t)
	if err != nil {
		return err
	}
	return atomicWrite(filepath.Join(root, pending), strings.NewReader(string(b)), "")
}

func load(root string) (*transaction, error) {
	b, err := os.ReadFile(filepath.Join(root, pending))
	if err != nil {
		return nil, err
	}
	var t transaction
	if err = json.Unmarshal(b, &t); err != nil {
		return nil, err
	}
	id, err := hex.DecodeString(t.ID)
	if err != nil || len(id) != 16 || !filepath.IsAbs(t.Install) || len(t.Files) != len(managed)+3 {
		return nil, errors.New("更新记录损坏，已保留原备份")
	}
	return &t, nil
}

func registration() (string, string, error) {
	k, err := registry.OpenKey(registry.CURRENT_USER, uninstallKey, registry.QUERY_VALUE)
	if err != nil {
		return "", "", err
	}
	defer k.Close()
	dir, _, err := k.GetStringValue("InstallLocation")
	if err != nil {
		return "", "", err
	}
	version, _, err := k.GetStringValue("DisplayVersion")
	return filepath.Clean(dir), version, err
}

func paths(install string) ([]string, error) {
	desktop, err := windows.KnownFolderPath(windows.FOLDERID_Desktop, 0)
	if err != nil {
		return nil, err
	}
	programs, err := windows.KnownFolderPath(windows.FOLDERID_Programs, 0)
	if err != nil {
		return nil, err
	}
	var out []string
	for _, name := range managed {
		out = append(out, filepath.Join(install, name))
	}
	return append(out, filepath.Join(desktop, "青橘放映室.lnk"), filepath.Join(programs, "青橘放映室.lnk"), filepath.Join(programs, "卸载青橘放映室.lnk")), nil
}

func (t *transaction) backup(root string) error {
	list, err := paths(t.Install)
	if err != nil {
		return err
	}
	for i, path := range list {
		dst := filepath.Join(t.work(root), fmt.Sprintf("backup-%d", i))
		if err = copyFile(path, dst, ""); err != nil {
			if i >= len(managed) && errors.Is(err, os.ErrNotExist) {
				t.Files = append(t.Files, "")
				continue
			}
			return err
		}
		sum, err := digest(dst)
		if err != nil {
			return err
		}
		t.Files = append(t.Files, sum)
	}
	k, err := registry.OpenKey(registry.CURRENT_USER, uninstallKey, registry.QUERY_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	t.Text = make(map[string]string)
	t.Numbers = make(map[string]uint32)
	for _, name := range stringsOwned {
		value, _, err := k.GetStringValue(name)
		if err != nil {
			return err
		}
		t.Text[name] = value
	}
	for _, name := range numbersOwned {
		value, _, err := k.GetIntegerValue(name)
		if err != nil {
			return err
		}
		t.Numbers[name] = uint32(value)
	}
	return t.save(root, "prepared")
}

func (t *transaction) restore(root string) error {
	list, err := paths(t.Install)
	if err != nil {
		return err
	}
	// Repeated recovery after a power failure is safe, even mid-restore.
	for i, path := range list {
		if t.Files[i] == "" {
			if i < len(managed) {
				return errors.New("原程序文件缺失")
			}
			err = os.Remove(path)
			if err != nil && !errors.Is(err, os.ErrNotExist) {
				return err
			}
			continue
		}
		src := filepath.Join(t.work(root), fmt.Sprintf("backup-%d", i))
		if err = copyFile(src, path, t.Files[i]); err != nil {
			return err
		}
	}
	k, _, err := registry.CreateKey(registry.CURRENT_USER, uninstallKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	for _, name := range stringsOwned {
		if err = k.SetStringValue(name, t.Text[name]); err != nil {
			return err
		}
	}
	for _, name := range numbersOwned {
		if err = k.SetDWordValue(name, t.Numbers[name]); err != nil {
			return err
		}
	}
	return nil
}
