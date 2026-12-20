//go:build windows && qingju_testkey

// Test-only UI stand-in, compiled inside a temporary copy of the desktop module.
package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"

	"xnm/desktop/internal/winupdate"
)

var version string

func main() {
	log := func(event string) {
		f, err := os.OpenFile(`C:\probe.log`, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600)
		if err != nil {
			panic(err)
		}
		fmt.Fprintln(f, version, event)
		f.Close()
	}
	if len(os.Args) == 3 && os.Args[1] == "install" {
		cmd := exec.Command(os.Args[2])
		cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: `"` + os.Args[2] + `" /S /D=C:\青橘 更新测试`}
		if err := cmd.Run(); err != nil {
			panic(err)
		}
		return
	}
	handoff, err := winupdate.Recover()
	if err != nil {
		log(err.Error())
		os.Exit(2)
	}
	if handoff {
		log("recover")
		return
	}
	if len(os.Args) > 1 {
		if err = winupdate.Launch(os.Args[1]); err != nil {
			log(err.Error())
			os.Exit(3)
		}
		log("accepted")
		return
	}
	log("restart")
	if version == "2.4.4" {
		os.Exit(4)
	}
	winupdate.Ready()
	for i := 0; i < 150; i++ {
		_, err := os.Stat(filepath.Join(os.Getenv("LOCALAPPDATA"), "QingJu", "windows-update", "pending.json"))
		if os.IsNotExist(err) {
			outcome := winupdate.Status()
			if winupdate.Status() != "" {
				log("repeated result")
				os.Exit(6)
			}
			log(outcome)
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	log("health handshake timed out")
	os.Exit(5)
}
