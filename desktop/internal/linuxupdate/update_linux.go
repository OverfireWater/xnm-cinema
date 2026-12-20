// Package linuxupdate hands an authenticated desktop update to an independent
// process. Only PackageKit and the restricted recovery command run as root.
package linuxupdate

import (
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
	"xnm/desktop/internal/update"
)

const (
	updater    = "/usr/lib/qingju/qingju-update"
	launcher   = "/usr/bin/qingju"
	readyEnv   = "QINGJU_UPDATE_READY"
	workPrefix = "/tmp/qingju-update-"
)

type deb struct{ path, version string }

func verified(dir string) (deb, error) {
	c, err := update.VerifyDir(dir, "linux")
	if err != nil {
		return deb{}, err
	}
	file := filepath.Join(dir, c.File)
	out, err := exec.Command("/usr/bin/dpkg-deb", "--field", file, "Package", "Version", "Architecture").Output()
	if err != nil || string(out) != "Package: qingju\nVersion: "+c.Version+"\nArchitecture: amd64\n" {
		return deb{}, errors.New("青橘安装包名称、架构或版本与清单不符")
	}
	return deb{file, c.Version}, nil
}

func installed() (version string, configured bool, err error) {
	out, err := exec.Command("/usr/bin/dpkg-query", "-W", "-f=${Version} ${Architecture} ${db:Status-Status}", "qingju:amd64").Output()
	f := strings.Fields(string(out))
	if err != nil || len(f) != 3 || f[1] != "amd64" {
		return "", false, errors.New("未找到已安装的青橘 amd64 软件包")
	}
	return f[0], f[2] == "installed", nil
}

func newer(next, old string) bool {
	return exec.Command("/usr/bin/dpkg", "--compare-versions", next, "gt", old).Run() == nil
}

func stateDir() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "qingju", "update"), nil
}

// Status returns the latest completed transaction, including failures.
func Status() string {
	dir, err := stateDir()
	if err != nil {
		return ""
	}
	path := filepath.Join(dir, "result")
	b, err := os.ReadFile(path)
	if err == nil {
		_ = os.Remove(path)
	}
	return string(b)
}

func report(message string) {
	dir, err := stateDir()
	if err != nil {
		return
	}
	f, err := os.CreateTemp(dir, "result-")
	if err != nil {
		return
	}
	defer os.Remove(f.Name())
	_, err = f.WriteString(message)
	if f.Close() == nil && err == nil {
		_ = os.Rename(f.Name(), filepath.Join(dir, "result"))
	}
}

// Ready is called by the restarted sidecar after the frontend has loaded.
// A short acknowledgement lets the first status query see the new result.
func Ready() {
	addr := os.Getenv(readyEnv)
	if !strings.HasPrefix(addr, workPrefix) {
		return
	}
	conn, err := net.DialTimeout("unix", addr, time.Second)
	if err != nil {
		return
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(time.Second))
	_, _ = conn.Read(make([]byte, 1))
}

func snapshot(src, dest string) (deb, error) {
	pkg, err := verified(src)
	if err != nil {
		return deb{}, err
	}
	if err := os.Mkdir(dest, 0700); err != nil {
		return deb{}, err
	}
	for _, name := range bundleFiles(pkg.version) {
		input, err := os.Open(filepath.Join(src, name))
		if err != nil {
			return deb{}, err
		}
		output, err := os.OpenFile(filepath.Join(dest, name), os.O_WRONLY|os.O_EXCL|os.O_CREATE, 0600)
		if err == nil {
			_, err = io.Copy(output, input)
			err = errors.Join(err, output.Close())
		}
		input.Close()
		if err != nil {
			return deb{}, err
		}
	}
	return pkg, nil
}

// Launch snapshots both bundles before handing them off. Keep the advisory lock
// open across exec and use pidfds to avoid races with PID reuse during shutdown.
func Launch(dir, backup string) error {
	if os.Geteuid() == 0 {
		return errors.New("请以普通桌面用户运行青橘更新器")
	}
	state, err := stateDir()
	if err != nil {
		return err
	}
	if err = os.MkdirAll(state, 0700); err != nil {
		return err
	}
	lock, err := os.OpenFile(filepath.Join(state, "lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	defer lock.Close()
	if unix.Flock(int(lock.Fd()), unix.LOCK_EX|unix.LOCK_NB) != nil {
		return errors.New("青橘更新正在进行中")
	}
	work, err := os.MkdirTemp("/tmp", "qingju-update-")
	if err != nil {
		return err
	}
	started := false
	defer func() {
		if !started {
			os.RemoveAll(work)
		}
	}()
	old, err := snapshot(backup, filepath.Join(work, "old"))
	if err != nil {
		return fmt.Errorf("校验恢复包失败：%w", err)
	}
	next, err := snapshot(dir, filepath.Join(work, "new"))
	if err != nil {
		return fmt.Errorf("校验更新包失败：%w", err)
	}
	current, ok, err := installed()
	if err != nil || !ok || current != old.version || !newer(next.version, current) {
		return errors.New("请核对已安装版本、恢复包和目标版本")
	}
	cmd := exec.Command(updater, "--apply", work)
	cmd.Dir = "/"
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	cmd.ExtraFiles = []*os.File{lock}
	for _, pid := range []int{os.Getpid(), os.Getppid()} {
		fd, err := unix.PidfdOpen(pid, 0)
		if err != nil {
			return err
		}
		f := os.NewFile(uintptr(fd), "owner")
		defer f.Close()
		cmd.ExtraFiles = append(cmd.ExtraFiles, f)
	}
	if err = cmd.Start(); err != nil {
		return err
	}
	started = true
	_ = cmd.Process.Release()
	return nil
}

func waitOwners(deadline time.Time) error {
	for _, fd := range []int32{4, 5} {
		fds := []unix.PollFd{{Fd: fd, Events: unix.POLLIN}}
		for {
			ms := time.Until(deadline).Milliseconds()
			if ms <= 0 {
				return errors.New("原窗口未按时关闭，已停止更新")
			}
			n, err := unix.Poll(fds, int(ms))
			if errors.Is(err, unix.EINTR) {
				continue
			}
			if err != nil || n == 0 || fds[0].Revents&unix.POLLIN == 0 {
				return errors.New("未确认原窗口退出，已停止更新")
			}
			break
		}
	}
	return nil
}

// Run is the entry point of the packaged executable. Its old executable inode
// remains mapped even while dpkg atomically replaces the file on disk.
func Run(args []string) error {
	if len(args) == 1 && args[0] == "--restore" {
		return restore()
	}
	if os.Geteuid() == 0 || len(args) != 2 || args[0] != "--apply" || !strings.HasPrefix(args[1], workPrefix) || filepath.Dir(args[1]) != "/tmp" || filepath.Clean(args[1]) != args[1] {
		return errors.New("更新事务参数无效")
	}
	work := args[1]
	for fd := 3; fd <= 5; fd++ {
		unix.CloseOnExec(fd)
	}
	defer unix.Close(3)
	defer os.RemoveAll(work)
	if err := waitOwners(time.Now().Add(30 * time.Second)); err != nil {
		report(err.Error())
		return err
	}
	old, err := verified(filepath.Join(work, "old"))
	if err != nil {
		return restart("恢复包复核失败，已停止更新")
	}
	next, err := verified(filepath.Join(work, "new"))
	if err != nil || !newer(next.version, old.version) {
		return restart("新版安装包复核失败，已停止更新")
	}
	return transaction{installed, installInteractive, recoverInteractive, checkUI, restart}.apply(old, next)
}

// Re-prompt only on an explicit user request. Never run a rejected downgrade
// through a different authorization path. The old cache remains on disk.
func retryRestore(err error) bool {
	if err == nil || errors.Is(err, errUnsupported) {
		return false
	}
	return exec.Command("/usr/bin/zenity", "--question", "--title=青橘放映室", "--text=恢复原版本未完成。请确认系统授权，或稍后使用保留的安装包恢复。", "--ok-label=重试恢复", "--cancel-label=稍后处理").Run() == nil
}
func installInteractive(path string, downgrade bool) error {
	for {
		err := install(path, downgrade)
		if !downgrade || !errors.Is(err, errDenied) || !retryRestore(err) {
			return err
		}
	}
}
func recoverInteractive(old deb) error {
	for {
		err := recoverPackage(old)
		if !errors.Is(err, errDenied) || !retryRestore(err) {
			return err
		}
	}
}
