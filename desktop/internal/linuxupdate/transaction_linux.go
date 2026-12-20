package linuxupdate

import (
	"errors"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

type transaction struct {
	query   func() (string, bool, error)
	install func(string, bool) error
	recover func(deb) error
	health  func(deb) error
	restart func(string) error
}

func (t transaction) apply(old, next deb) error {
	v, ok, err := t.query()
	if err != nil || v != old.version || !ok {
		return t.restart("本机版本已变化，已停止更新")
	}
	err = t.install(next.path, false)
	v, ok, queryErr := t.query()
	if queryErr != nil {
		return t.restart("未能确认安装结果，请检查系统软件包状态")
	}
	if errors.Is(err, errDenied) {
		if v == old.version && ok {
			return t.restart("更新授权未通过或已取消，仍使用 " + v)
		}
		return t.restart("更新授权未通过或已取消，请检查当前安装状态")
	}
	if v == old.version && ok {
		return t.restart("更新未完成，仍使用 " + v)
	}
	if v == old.version {
		// A failed unpack can leave the original package unconfigured.
		err = t.install(old.path, true)
		v, ok, queryErr = t.query()
		if errors.Is(err, errDenied) {
			return t.restart("恢复授权未通过或已取消，请检查当前版本")
		}
		if queryErr == nil && ok && v == old.version {
			return t.restart("更新未完成，已恢复至 " + v)
		}
		return t.restart("原版本尚未正确安装，请手动安装 " + old.version + " 版青橘")
	}
	if v != next.version {
		return t.restart("当前版本与本次更新不符，已停止自动恢复")
	}
	reason := "新版安装未完成"
	if err == nil && ok {
		if t.health(next) == nil {
			return nil
		}
		reason = "新版窗口未就绪"
	}
	// Another frontend may have changed the package while the UI was starting.
	v, _, queryErr = t.query()
	if queryErr != nil || v != next.version {
		return t.restart(reason + "，本机软件包状态已变化，已停止自动恢复")
	}
	err = t.install(old.path, true)
	v, ok, queryErr = t.query()
	// Some APT backends silently skip local downgrades. A reported success
	// without a matching installed version does not count as recovery.
	if queryErr == nil && v == next.version && (err == nil || errors.Is(err, errUnsupported)) {
		err = t.recover(old)
		v, ok, queryErr = t.query()
	}
	if errors.Is(err, errDenied) {
		return t.restart(reason + "，恢复授权未通过或已取消，请检查当前版本")
	}
	if queryErr == nil && ok && v == old.version {
		return t.restart(reason + "，已回滚至 " + v)
	}
	return t.restart(reason + "，自动恢复失败，请手动安装 " + old.version + " 版青橘")
}

func restart(message string) error {
	report(message)
	cmd := exec.Command(launcher)
	if err := cmd.Start(); err != nil {
		report(message + "。请从应用菜单重新打开青橘")
		return err
	}
	return cmd.Process.Release()
}

func checkUI(pkg deb) error {
	socket := filepath.Join(filepath.Dir(filepath.Dir(pkg.path)), "ready.sock")
	return startUI(exec.Command(launcher), socket, pkg.version, 60*time.Second)
}

func startUI(cmd *exec.Cmd, socket, version string, timeout time.Duration) error {
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: socket, Net: "unix"})
	if err != nil {
		return err
	}
	defer listener.Close()
	cmd.Env = append(os.Environ(), readyEnv+"="+socket)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := cmd.Start(); err != nil {
		return err
	}
	exited := make(chan struct{})
	go func() { _ = cmd.Wait(); close(exited); listener.Close() }()
	_ = listener.SetDeadline(time.Now().Add(timeout))
	conn, err := listener.AcceptUnix()
	if err == nil {
		defer conn.Close()
		report("已更新至 " + version)
		_, _ = conn.Write([]byte{1})
		return nil
	}
	// Stop only this attempt. The GTK child owns the sidecar's stdin pipe.
	select {
	case <-exited:
	default:
		_ = cmd.Process.Signal(syscall.SIGTERM)
		select {
		case <-exited:
		case <-time.After(3 * time.Second):
			_ = cmd.Process.Kill()
			<-exited
		}
	}
	return err
}
