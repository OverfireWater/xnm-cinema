package linuxupdate

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
)

const receipt = "/run/qingju-update/upgrade"

func bundleFiles(version string) []string {
	return []string{"version.txt", "CHANGELOG.md", "update.json", "update.json.sig", "qingju_" + version + "_amd64.deb"}
}

// The unprivileged process opens user files. pkexec receives only a bounded
// stream, never a user-chosen path, dpkg option, version or executable.
func sendBundle(w io.Writer, pkg deb) error {
	for _, name := range bundleFiles(pkg.version) {
		f, err := os.Open(filepath.Join(filepath.Dir(pkg.path), name))
		if err != nil {
			return err
		}
		info, err := f.Stat()
		if err == nil {
			err = binary.Write(w, binary.BigEndian, info.Size())
		}
		if err == nil {
			_, err = io.CopyN(w, f, info.Size())
		}
		f.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func receiveBundle(r io.Reader, dir, version string) (deb, error) {
	limits := [...]int64{128, 256 << 10, 32 << 10, 256, 4 << 30}
	for i, name := range bundleFiles(version) {
		var n int64
		if err := binary.Read(r, binary.BigEndian, &n); err != nil || n <= 0 || n > limits[i] {
			return deb{}, errors.New("无效的恢复包长度")
		}
		f, err := os.OpenFile(filepath.Join(dir, name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return deb{}, err
		}
		_, err = io.CopyN(f, r, n)
		if err = errors.Join(err, f.Close()); err != nil {
			return deb{}, err
		}
	}
	pkg, err := verified(dir)
	if err != nil || pkg.version != version {
		return deb{}, errors.New("恢复包与本次升级不匹配")
	}
	return pkg, nil
}

func recoverPackage(pkg deb) error {
	cmd := exec.Command("/usr/bin/pkexec", "--disable-internal-agent", updater, "--restore")
	pipe, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		return err
	}
	writeErr := sendBundle(pipe, pkg)
	_ = pipe.Close()
	if err = cmd.Wait(); err != nil {
		if code := cmd.ProcessState.ExitCode(); code == 126 || code == 127 {
			return errDenied
		}
		return err
	}
	return writeErr
}

// preinst records the root-owned old executable's device and inode while it
// still exists. The live parent must be that very executable, not a copy or
// the freshly installed updater. The receipt expires even if recovery crashes.
func previousVersion(record []byte, current, identity string, now time.Time) (string, error) {
	fields := strings.Fields(string(record))
	invalid := errors.New("未找到本次升级的有效恢复记录")
	if len(fields) != 4 || fields[1] != current || fields[2] != identity {
		return "", invalid
	}
	stamp, err := strconv.ParseInt(fields[3], 10, 64)
	age := now.Sub(time.Unix(stamp, 0))
	if err != nil || age < 0 || age > 20*time.Minute || !regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+-[0-9]+$`).MatchString(fields[0]) || !newer(current, fields[0]) {
		return "", invalid
	}
	return fields[0], nil
}

func ancestorIdentity(uid uint32) (string, error) {
	pid := os.Getppid()
	for depth := 0; depth < 16 && pid > 1; depth++ {
		proc := fmt.Sprintf("/proc/%d", pid)
		var owner, exe syscall.Stat_t
		if syscall.Stat(proc, &owner) == nil && uint32(owner.Uid) == uid && syscall.Stat(proc+"/exe", &exe) == nil && exe.Uid == 0 && exe.Mode&022 == 0 {
			return fmt.Sprintf("%d:%d", exe.Dev, exe.Ino), nil
		}
		status, err := os.ReadFile(proc + "/status")
		if err != nil {
			break
		}
		parent := 0
		for _, line := range strings.Split(string(status), "\n") {
			if strings.HasPrefix(line, "PPid:") {
				parent, _ = strconv.Atoi(strings.TrimSpace(strings.TrimPrefix(line, "PPid:")))
				break
			}
		}
		if parent <= 0 || parent == pid {
			break
		}
		pid = parent
	}
	return "", errors.New("恢复请求来源无效")
}

func restore() error {
	uid, err := strconv.ParseUint(os.Getenv("PKEXEC_UID"), 10, 32)
	if err != nil || uid == 0 || os.Geteuid() != 0 {
		return errors.New("恢复必须由桌面更新器通过系统授权启动")
	}
	os.Clearenv()
	_ = os.Setenv("PATH", "/usr/sbin:/usr/bin:/sbin:/bin")
	_ = os.Setenv("LC_ALL", "C")
	identity, err := ancestorIdentity(uint32(uid))
	if err != nil {
		return err
	}
	data, err := os.ReadFile(receipt)
	if err != nil {
		return err
	}
	current, _, err := installed()
	if err != nil {
		return err
	}
	previous, err := previousVersion(data, current, identity, time.Now())
	if err != nil {
		return err
	}
	dir, err := os.MkdirTemp("/var/tmp", "qingju-recovery-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	pkg, err := receiveBundle(os.Stdin, dir, previous)
	if err != nil {
		return err
	}
	// Serialize the final version check and consumption with other APT frontends.
	lock, err := os.OpenFile("/var/lib/dpkg/lock-frontend", os.O_RDWR|os.O_CREATE, 0600)
	if err != nil {
		return err
	}
	defer lock.Close()
	if err := unix.FcntlFlock(lock.Fd(), unix.F_SETLK, &unix.Flock_t{Type: unix.F_WRLCK}); err != nil {
		return err
	}
	v, _, err := installed()
	latest, readErr := os.ReadFile(receipt)
	if err != nil || v != current || readErr != nil || string(latest) != string(data) {
		return errors.New("升级记录已变化")
	}
	if _, err := previousVersion(latest, v, identity, time.Now()); err != nil {
		return err
	}
	if err = os.Remove(receipt); err != nil {
		return err
	}
	cmd := exec.Command("/usr/bin/dpkg", "--install", pkg.path)
	cmd.Env = append(os.Environ(), "DPKG_FRONTEND_LOCKED=1", "DEBIAN_FRONTEND=noninteractive")
	return cmd.Run()
}
