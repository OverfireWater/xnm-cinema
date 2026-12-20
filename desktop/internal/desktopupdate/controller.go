// Package desktopupdate owns the per-process update transaction. The browser
// supplies actions only. Package identity, downloads and installation stay native.
package desktopupdate

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"

	"xnm/desktop/internal/update"
)

type source interface {
	Check(context.Context, string, string) (*update.Candidate, error)
	Exact(context.Context, string, string) (*update.Candidate, error)
	Download(context.Context, *update.Candidate, string, func(int64)) error
}

type Host struct {
	Platform, Version string
	Ready             func()
	Result            func() string
	Launch            func(target, backup string) error
	Quit              func()
}

type Status struct {
	State    string `json:"state"`
	Current  string `json:"current"`
	Latest   string `json:"latest"`
	Notes    string `json:"notes"`
	Method   string `json:"method"`
	Error    string `json:"error"`
	Message  string `json:"message"`
	Size     int64  `json:"size"`
	Received int64  `json:"received"`
	Speed    int64  `json:"speed"`
	Auto     bool   `json:"auto"`
}

type Controller struct {
	host        Host
	repo        source
	verify      func(string, string) (*update.Candidate, error)
	pref, cache string
	mu          sync.Mutex
	ready       bool
	status      Status
	offered     *update.Candidate
	cancel      context.CancelFunc
}

func New(h Host) (*Controller, error) {
	config, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	cache, err := os.UserCacheDir()
	if err != nil {
		return nil, err
	}
	c := &Controller{host: h, repo: update.Client{}, verify: update.VerifyDir, pref: filepath.Join(config, "qingju", "no-auto-update"), cache: filepath.Join(cache, "qingju", "updates")}
	_, err = os.Stat(c.pref)
	c.status = Status{State: "idle", Current: h.Version, Method: "完整包更新", Auto: errors.Is(err, os.ErrNotExist)}
	return c, nil
}

func (c *Controller) Action(action string) (Status, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	switch action {
	case "ready":
		if !c.ready {
			c.ready = true
			c.host.Ready()
			if c.status.Auto {
				c.checkLocked()
			}
			c.status.Message = c.host.Result()
		}
	case "status":
	case "check":
		if c.ready && c.cancel == nil && c.status.State != "installing" {
			c.status.Message = ""
			c.checkLocked()
		}
	case "auto-on", "auto-off":
		var err error
		if action == "auto-on" {
			err = os.Remove(c.pref)
			if errors.Is(err, os.ErrNotExist) {
				err = nil
			}
		} else if err = os.MkdirAll(filepath.Dir(c.pref), 0700); err == nil {
			err = os.WriteFile(c.pref, []byte("off\n"), 0600)
		}
		if err != nil {
			return c.status, errors.New("保存更新偏好失败")
		}
		c.status.Auto = action == "auto-on"
	case "start":
		if c.cancel == nil && c.offered != nil && c.status.State != "installing" {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
			c.cancel = cancel
			c.status.State = "downloading"
			c.status.Error, c.status.Message = "", ""
			c.status.Received, c.status.Speed = 0, 0
			go c.install(ctx, c.offered)
		}
	case "cancel":
		if c.cancel != nil && (c.status.State == "downloading" || c.status.State == "verifying") {
			c.cancel()
		}
	default:
		return c.status, errors.New("未知的更新操作")
	}
	return c.status, nil
}

func (c *Controller) checkLocked() {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	c.cancel = cancel
	c.offered = nil
	c.status = Status{State: "checking", Current: c.host.Version, Method: "完整包更新", Auto: c.status.Auto}
	go func() {
		offered, err := c.repo.Check(ctx, c.host.Version, c.host.Platform)
		c.mu.Lock()
		defer c.mu.Unlock()
		c.cancel()
		c.cancel = nil
		if err != nil {
			c.status.State = "error"
			c.status.Error = "检查失败：" + err.Error()
			return
		}
		if offered == nil {
			c.status.State = "current"
			return
		}
		c.offered = offered
		c.status.State = "available"
		c.status.Latest = offered.Version
		c.status.Size = offered.Size
		c.status.Notes = offered.Notes
	}()
}

func (c *Controller) install(ctx context.Context, target *update.Candidate) {
	err := c.prepare(ctx, target)
	c.mu.Lock()
	c.cancel()
	c.cancel = nil
	c.status.Speed = 0
	c.status.Size = target.Size
	c.status.Message = ""
	if err != nil {
		if errors.Is(err, context.Canceled) {
			c.status.State = "cancelled"
			c.status.Received = 0
		} else {
			c.status.State = "error"
			c.status.Error = err.Error()
		}
	}
	c.mu.Unlock()
	if err == nil {
		c.host.Quit()
	}
}

// The rollback DEB is verified before use even if it came from our own cache.
func (c *Controller) backup(ctx context.Context) (string, error) {
	path := filepath.Join(c.cache, "rollback-"+c.host.Version)
	if old, err := c.verify(path, "linux"); err == nil && old.Version == c.host.Version {
		return path, nil
	}
	old, err := c.repo.Exact(ctx, c.host.Version, "linux")
	if err != nil {
		return "", err
	}
	stage, err := os.MkdirTemp(c.cache, "rollback-stage-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)
	if err = c.download(ctx, old, stage, "正在准备当前版本的恢复包"); err != nil {
		return "", err
	}
	if err = os.RemoveAll(path); err != nil {
		return "", err
	}
	if err = os.Rename(stage, path); err != nil {
		return "", err
	}
	// Only the currently installed release is a valid rollback target.
	entries, _ := os.ReadDir(c.cache)
	for _, e := range entries {
		if e.IsDir() && e.Name() != filepath.Base(path) && len(e.Name()) > 9 && e.Name()[:9] == "rollback-" && e.Name()[9] >= '0' && e.Name()[9] <= '9' {
			os.RemoveAll(filepath.Join(c.cache, e.Name()))
		}
	}
	return path, nil
}

func (c *Controller) prepare(ctx context.Context, target *update.Candidate) error {
	if err := os.MkdirAll(c.cache, 0700); err != nil {
		return err
	}
	dir, err := os.MkdirTemp(c.cache, "incoming-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	if err = space(dir, target.Size*3+64<<20); err != nil {
		return err
	}
	var backup string
	if c.host.Platform == "linux" {
		backup, err = c.backup(ctx)
		if err != nil {
			return fmt.Errorf("准备旧版本恢复包失败，已保留当前版本：%w", err)
		}
	}
	if err = c.download(ctx, target, dir, ""); err != nil {
		return err
	}
	c.mu.Lock()
	if ctx.Err() != nil {
		c.mu.Unlock()
		return ctx.Err()
	}
	c.status.State = "installing"
	c.status.Message = "正在准备重启"
	c.mu.Unlock()
	if err = c.host.Launch(dir, backup); err != nil {
		return fmt.Errorf("启动更新程序失败：%w", err)
	}
	return nil
}

func (c *Controller) download(ctx context.Context, pkg *update.Candidate, dir, msg string) error {
	c.mu.Lock()
	c.status.Message = msg
	c.status.State = "downloading"
	c.status.Size = pkg.Size
	c.status.Speed = 0
	c.status.Received = 0
	c.mu.Unlock()
	last, at := int64(0), time.Now()
	err := c.repo.Download(ctx, pkg, dir, func(n int64) {
		c.mu.Lock()
		defer c.mu.Unlock()
		elapsed := time.Since(at)
		if n < last {
			last, at = 0, time.Now()
			c.status.Speed = 0
		} else if elapsed >= 300*time.Millisecond {
			speed := int64(float64(n-last) / elapsed.Seconds())
			if c.status.Speed > 0 {
				speed = (speed + c.status.Speed) / 2
			}
			c.status.Speed = speed
			last, at = n, time.Now()
		}
		c.status.Received = n
	})
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		return err
	}
	c.mu.Lock()
	c.status.State = "verifying"
	c.status.Speed = 0
	c.mu.Unlock()
	got, err := c.verify(dir, c.host.Platform)
	if err != nil {
		return err
	}
	if got.Version != pkg.Version || got.File != pkg.File || got.Size != pkg.Size {
		return errors.New("安装包与检测到的版本不符")
	}
	return ctx.Err()
}
