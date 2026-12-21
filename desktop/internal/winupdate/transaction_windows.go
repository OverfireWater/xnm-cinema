package winupdate

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
	"xnm/desktop/internal/update"
)

// Set in both binaries by build.sh. The new UI must confirm its own build.
var version string

const healthEnv = "QINGJU_UPDATE_HEALTH"

func newer(next, current string) bool {
	var parts [2][3]uint32
	for j, text := range []string{next, current} {
		values := strings.Split(text, ".")
		if len(values) != 3 {
			return false
		}
		for i, v := range values {
			n, err := strconv.ParseUint(v, 10, 32)
			if err != nil {
				return false
			}
			parts[j][i] = uint32(n)
		}
	}
	a, b := parts[0], parts[1]
	for i := range a {
		if a[i] != b[i] {
			return a[i] > b[i]
		}
	}
	return false
}

func installed() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	dir, v, err := registration()
	if err != nil || !strings.EqualFold(exe, filepath.Join(dir, "QingJu.exe")) || v != version || version == "" {
		return "", errors.New("安装路径或版本不匹配，请从已安装的青橘放映室发起更新")
	}
	return dir, nil
}

// Launch returns only after the independent updater has the old process handle,
// verified its own immutable copy of the package, and accepted the transaction.
func Launch(dir string) error {
	root, err := directory()
	if err != nil {
		return err
	}
	gate, err := lock(filepath.Join(root, "launch.lock"))
	if err != nil {
		return err
	}
	defer gate.Close()
	if _, err = load(root); !errors.Is(err, os.ErrNotExist) {
		return errors.New("上次更新尚未结束，请重新启动后重试")
	}
	install, err := installed()
	if err != nil {
		return err
	}
	c, err := update.VerifyDir(dir, "windows")
	if err != nil {
		return err
	}
	if !newer(c.Version, version) {
		return errors.New("安装包版本未高于当前版本")
	}
	var nonce [16]byte
	if _, err = rand.Read(nonce[:]); err != nil {
		return err
	}
	t := transaction{ID: hex.EncodeToString(nonce[:]), Install: install, From: version, To: c.Version}
	work := t.work(root)
	if err = os.Mkdir(work, 0700); err != nil {
		return err
	}
	accepted := false
	defer func() {
		if !accepted {
			os.Remove(filepath.Join(root, pending))
			os.RemoveAll(work)
		}
	}()
	for _, file := range []string{"version.txt", "CHANGELOG.md", "update.json", "update.json.sig", c.File} {
		if err = copyFile(filepath.Join(dir, file), filepath.Join(work, file), ""); err != nil {
			return err
		}
	}
	if err = t.backup(root); err != nil {
		return fmt.Errorf("备份旧版本失败：%w", err)
	}
	if err = t.handoff(root); err != nil {
		return err
	}
	accepted = true
	return nil
}

func (t *transaction) handoff(root string) error {
	work := t.work(root)
	// The running updater must not lock the copy that NSIS replaces.
	runner := filepath.Join(work, "Updater.exe")
	if err := copyFile(filepath.Join(work, "backup-1"), runner, t.Files[1]); err != nil {
		return err
	}
	cmd := exec.Command(runner, t.ID, strconv.Itoa(os.Getpid()))
	cmd.Dir = work
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	defer stdout.Close()
	if err = cmd.Start(); err != nil {
		return err
	}
	ch := make(chan string, 1)
	go func() { line, _ := bufio.NewReader(stdout).ReadString('\n'); ch <- strings.TrimSpace(line) }()
	select {
	case line := <-ch:
		if line == "accepted" {
			go cmd.Wait()
			return nil
		}
		cmd.Wait()
		return fmt.Errorf("更新器启动失败：%s", line)
	case <-time.After(90 * time.Second):
		cmd.Process.Kill()
		cmd.Wait()
		return errors.New("更新器启动超时")
	}
}

// Recover runs before opening the loopback listener. A live updater owns all
// starts except its single health-check process. true tells the caller to exit.
func Recover() (bool, error) {
	root, err := directory()
	if err != nil {
		return false, err
	}
	gate, err := lock(filepath.Join(root, "launch.lock"))
	if err != nil {
		return false, err
	}
	defer gate.Close()
	t, err := load(root)
	if errors.Is(err, os.ErrNotExist) {
		// Windows keeps the running updater image open until exit. Only
		// collect our own transaction directories. Never glob a user path
		// or traverse the separate updates/base-* hard-linked cache.
		dirs, _ := os.ReadDir(root)
		for _, d := range dirs {
			id, ok := strings.CutPrefix(d.Name(), "txn-")
			if !ok || !d.IsDir() || len(id) != 32 {
				continue
			}
			if _, err := hex.DecodeString(id); err == nil {
				os.RemoveAll(filepath.Join(root, d.Name()))
			}
		}
		return false, nil
	}
	if err != nil {
		return false, err
	}
	exe, err := os.Executable()
	if err != nil || !strings.EqualFold(exe, filepath.Join(t.Install, "QingJu.exe")) {
		return false, errors.New("待恢复的更新属于另一安装目录")
	}
	worker, err := lock(filepath.Join(root, "worker.lock"))
	if errors.Is(err, windows.ERROR_SHARING_VIOLATION) {
		return os.Getenv(healthEnv) != t.ID, nil
	}
	if err != nil {
		return false, err
	}
	worker.Close()
	if t.Phase == "prepared" || t.Phase == "committed" {
		if err = os.Remove(filepath.Join(root, pending)); err != nil {
			return false, err
		}
		os.RemoveAll(t.work(root))
		return false, nil
	}
	if err = t.handoff(root); err != nil {
		return false, err
	}
	return true, nil
}

// Ready is called only when the web UI and local server are ready for use.
func Ready() {
	id := os.Getenv(healthEnv)
	if id == "" {
		return
	}
	root, err := directory()
	if err != nil {
		return
	}
	t, err := load(root)
	if err != nil || t.ID != id || t.To != version || t.Phase != "starting" {
		return
	}
	if err = atomicWrite(filepath.Join(t.work(root), "ready"), strings.NewReader(fmt.Sprintf("%d %s", os.Getpid(), version)), ""); err != nil {
		return
	}
	for i := 0; i < 40; i++ {
		if _, err := os.Stat(filepath.Join(root, pending)); errors.Is(err, os.ErrNotExist) {
			return
		}
		time.Sleep(25 * time.Millisecond)
	}
}

func Status() string {
	root, err := directory()
	if err != nil {
		return ""
	}
	gate, err := lock(filepath.Join(root, "status.lock"))
	if err != nil {
		return ""
	}
	defer gate.Close()
	path := filepath.Join(root, result)
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	_ = os.Remove(path)
	return string(b)
}

func (t *transaction) finish(root, msg string) error {
	if err := atomicWrite(filepath.Join(root, result), strings.NewReader(msg), ""); err != nil {
		return err
	}
	if err := t.save(root, "committed"); err != nil {
		return err
	}
	if err := os.Remove(filepath.Join(root, pending)); err != nil {
		return err
	}
	// Backup and downloaded setup can be deleted now. The runner is cleaned
	// on a later startup when the OS releases it.
	os.RemoveAll(t.work(root))
	return nil
}

func (t *transaction) start(root string) error {
	cmd := exec.Command(filepath.Join(t.Install, "QingJu.exe"))
	cmd.Dir = t.Install
	cmd.Env = append(os.Environ(), healthEnv+"="+t.ID)
	if err := cmd.Start(); err != nil {
		return err
	}
	exit := make(chan error, 1)
	go func() { exit <- cmd.Wait() }()
	timer := time.NewTimer(60 * time.Second)
	defer timer.Stop()
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-exit:
			return errors.New("新版提前退出")
		case <-timer.C:
			cmd.Process.Kill()
			<-exit
			return errors.New("新版启动超时")
		case <-ticker.C:
			b, err := os.ReadFile(filepath.Join(t.work(root), "ready"))
			if err == nil && string(b) == fmt.Sprintf("%d %s", cmd.Process.Pid, t.To) {
				return nil
			}
		}
	}
}

func (t *transaction) install(root string) error {
	work := t.work(root)
	c, err := update.VerifyDir(work, "windows")
	if err != nil {
		return err
	}
	if c.Version != t.To || !newer(t.To, t.From) {
		return errors.New("更新版本已变化")
	}
	if err = t.save(root, "installing"); err != nil {
		return err
	}
	setup := filepath.Join(work, c.File)
	cmd := exec.Command(setup)
	cmd.Dir = work
	// NSIS consumes all remaining characters after /D=. Go's default argument
	// quoting would quote the whole switch and silently select the default path.
	cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: `"` + setup + `" /S /D=` + t.Install}
	if err = cmd.Run(); err != nil {
		return fmt.Errorf("静默安装失败：%w", err)
	}
	dir, v, err := registration()
	if err != nil || !strings.EqualFold(dir, t.Install) || v != t.To {
		return errors.New("安装结果版本或目录不一致")
	}
	for _, name := range managed {
		info, e := os.Lstat(filepath.Join(dir, name))
		if e != nil || !info.Mode().IsRegular() || info.Size() == 0 {
			return fmt.Errorf("安装缺少 %s", name)
		}
	}
	if err = t.save(root, "starting"); err != nil {
		return err
	}
	return t.start(root)
}

// Run is the sole entry point of the private updater copy.
func Run(id string, parentPID uint32) error {
	root, err := directory()
	if err != nil {
		return err
	}
	worker, err := lock(filepath.Join(root, "worker.lock"))
	if err != nil {
		return err
	}
	defer worker.Close()
	t, err := load(root)
	if err != nil {
		return err
	}
	self, err := os.Executable()
	if err != nil || t.ID != id || !strings.EqualFold(self, filepath.Join(t.work(root), "Updater.exe")) {
		return errors.New("更新事务不匹配")
	}
	ph, err := windows.OpenProcess(windows.SYNCHRONIZE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, parentPID)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(ph)
	var path [32768]uint16
	size := uint32(len(path))
	if err = windows.QueryFullProcessImageName(ph, 0, &path[0], &size); err != nil || !strings.EqualFold(windows.UTF16ToString(path[:size]), filepath.Join(t.Install, "QingJu.exe")) {
		return errors.New("更新请求来源无效")
	}
	if t.Phase == "prepared" {
		dir, v, e := registration()
		if e != nil || !strings.EqualFold(dir, t.Install) || v != t.From || v != version {
			return errors.New("原版本已改变")
		}
		c, e := update.VerifyDir(t.work(root), "windows")
		if e != nil {
			return e
		}
		if c.Version != t.To || !newer(t.To, v) {
			return errors.New("目标版本无效")
		}
	}
	fmt.Println("accepted")
	event, err := windows.WaitForSingleObject(ph, 30000)
	if err != nil || event != windows.WAIT_OBJECT_0 {
		if t.Phase == "prepared" {
			return t.finish(root, "旧版本未退出，已取消更新")
		}
		return errors.New("等待原程序退出超时")
	}
	reason := "上次更新意外中断"
	if t.Phase == "prepared" {
		if err = t.install(root); err == nil {
			return t.finish(root, "已更新至 "+t.To)
		}
		reason = err.Error()
	}
	if err = t.restore(root); err != nil {
		_ = atomicWrite(filepath.Join(root, result), strings.NewReader("恢复失败，已保留备份："+err.Error()), "")
		return err
	}
	if err = t.finish(root, reason+"，已恢复至 "+t.From); err != nil {
		return err
	}
	old := exec.Command(filepath.Join(t.Install, "QingJu.exe"))
	old.Dir = t.Install
	return old.Start()
}
