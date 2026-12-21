// Package desktopupdate owns the per-process update transaction. The browser
// supplies actions only. Package identity, downloads and installation stay native.
package desktopupdate

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"xnm/desktop/internal/update"
)

type source interface {
	Check(context.Context, string, string) (*update.Candidate, error)
	Exact(context.Context, string, string) (*update.Candidate, error)
	Download(context.Context, *update.Candidate, string, func(int64)) error
	Delta(context.Context, *update.Candidate, string, string, string, func(int64)) (string, error)
}

type Host struct {
	Platform, Version string
	Ready             func()
	Result            func() string
	Launch            func(target, backup string) error
	Quit              func()
}

type Status struct {
	State     string `json:"state"`
	Current   string `json:"current"`
	Latest    string `json:"latest"`
	Notes     string `json:"notes"`
	Method    string `json:"method"`
	Error     string `json:"error"`
	Message   string `json:"message"`
	Size      int64  `json:"size"`
	Received  int64  `json:"received"`
	Speed     int64  `json:"speed"`
	Auto      bool   `json:"auto"`
	ElapsedMS int64  `json:"elapsed_ms"`
	CheckedAt int64  `json:"checked_at"`
	Retryable bool   `json:"retryable"`
}

// A check must always reach a terminal state. The UI treats "checking" without
// progress as a hang, so every worker clears its own cancel and writes a result
// unless a newer check has superseded it.
const checkBudget = 25 * time.Second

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
	checkSeq    int
	checkStart  time.Time
	// deltaReady decides whether an incremental patch exists for the installed
	// version. It is a field so tests can exercise the delta path without a
	// fully signed fixture.
	deltaReady func(*update.Candidate, string) bool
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
	// Only prefer a patch that actually transfers fewer bytes than the full
	// installer; otherwise the full download is the better path.
	c.deltaReady = func(cand *update.Candidate, current string) bool { return cand.WorthDelta(current) }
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
		if c.status.State == "checking" {
			c.status.ElapsedMS = time.Since(c.checkStart).Milliseconds()
		}
	case "check":
		// Supersede an in-flight check so a retry never silently no-ops. A
		// download or install stays untouched.
		if !c.ready {
			return c.status, errors.New("更新服务尚未就绪，请稍后重试")
		}
		if c.status.State == "installing" {
			return c.status, errors.New("正在安装更新，请稍候")
		}
		if c.status.State == "downloading" || c.status.State == "verifying" {
			return c.status, errors.New("正在下载更新，请先取消或等待完成")
		}
		c.status.Message, c.status.Error, c.status.Retryable = "", "", false
		c.checkLocked()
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
		if c.status.State == "checking" && c.cancel != nil {
			// The check worker observes cancellation and restores an idle state.
			c.cancel()
		} else if c.cancel != nil && (c.status.State == "downloading" || c.status.State == "verifying") {
			c.cancel()
		}
	default:
		return c.status, errors.New("未知的更新操作")
	}
	return c.status, nil
}

func (c *Controller) checkLocked() {
	if c.status.State == "checking" && c.cancel != nil {
		c.cancel()
	}
	ctx, cancel := context.WithTimeout(context.Background(), checkBudget)
	c.checkSeq++
	seq := c.checkSeq
	c.cancel = cancel
	c.offered = nil
	start := time.Now()
	c.checkStart = start
	previous := c.status
	c.status = Status{State: "checking", Current: c.host.Version, Method: "完整包更新", Auto: previous.Auto, CheckedAt: previous.CheckedAt}
	go func() {
		offered, err := c.repo.Check(ctx, c.host.Version, c.host.Platform)
		// Read the cause before releasing the context: Cancel() reports
		// context.Canceled even after a deadline fired.
		cause := ctx.Err()
		elapsed := time.Since(start)
		cancel()
		c.mu.Lock()
		defer c.mu.Unlock()
		if seq != c.checkSeq {
			return
		}
		c.cancel = nil
		c.status.ElapsedMS = elapsed.Milliseconds()
		switch {
		case errors.Is(cause, context.DeadlineExceeded):
			c.status.State = "error"
			c.status.Error = fmt.Sprintf("检查更新超时（%s），请检查网络后重试", elapsed.Round(time.Second))
			c.status.Retryable = true
		case errors.Is(cause, context.Canceled):
			c.status.State = "idle"
			c.status.Message = "已取消本次检查"
		case err != nil:
			c.status.State = "error"
			c.status.Error = "检查失败：" + err.Error()
			c.status.Retryable = true
		case offered == nil:
			c.status.State = "current"
			c.status.CheckedAt = time.Now().Unix()
		default:
			c.offered = offered
			c.status.State = "available"
			c.status.Latest = offered.Version
			c.status.Size = offered.Size
			c.status.Notes = offered.Notes
			c.status.CheckedAt = time.Now().Unix()
		}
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
	method := ""
	if base, ok := c.deltaBase(backup); ok && c.deltaReady(target, c.host.Version) {
		// A patch may still fail (network, integrity, space). Falling back to
		// the full installer keeps the update possible and never blocks it.
		if method, err = c.delta(ctx, target, base, dir); err != nil {
			method = ""
			if ctx.Err() != nil {
				return ctx.Err()
			}
			c.mu.Lock()
			c.status.Message = "增量更新不可用，改为下载完整安装包"
			c.mu.Unlock()
		}
	}
	if method == "" {
		if err = c.download(ctx, target, dir, ""); err != nil {
			return err
		}
		method = "完整包更新"
	}
	c.rememberBase(dir, target)
	c.mu.Lock()
	if ctx.Err() != nil {
		c.mu.Unlock()
		return ctx.Err()
	}
	c.status.Method = method
	c.status.State = "installing"
	c.status.Message = "正在准备重启"
	c.mu.Unlock()
	if err = c.host.Launch(dir, backup); err != nil {
		return fmt.Errorf("启动更新程序失败：%w", err)
	}
	return nil
}

// deltaBase returns the verified installer of the installed version. Linux
// reuses the rollback DEB that was just prepared, Windows uses the cached
// installer saved after the previous update.
func (c *Controller) deltaBase(backup string) (string, bool) {
	var dirs []string
	if c.host.Platform == "linux" && backup != "" {
		dirs = append(dirs, backup)
	}
	dirs = append(dirs, filepath.Join(c.cache, "base-"+c.host.Version))
	for _, dir := range dirs {
		got, err := c.verify(dir, c.host.Platform)
		if err == nil && got.Version == c.host.Version && got.File != "" {
			return filepath.Join(dir, got.File), true
		}
	}
	return "", false
}

func (c *Controller) delta(ctx context.Context, target *update.Candidate, base, dir string) (string, error) {
	patch := target.DeltaSize(c.host.Version)
	c.mu.Lock()
	c.status.State = "downloading"
	c.status.Method = update.DeltaMethod
	c.status.Message = ""
	c.status.Size = patch
	c.status.Received, c.status.Speed = 0, 0
	c.mu.Unlock()
	track := speedTracker(c)
	method, err := c.repo.Delta(ctx, target, c.host.Version, base, dir, track)
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if err != nil {
		return "", err
	}
	c.mu.Lock()
	c.status.State = "verifying"
	c.status.Message = "正在校验重建的安装包"
	c.status.Speed = 0
	c.status.Received = c.status.Size
	c.mu.Unlock()
	got, err := c.verify(dir, c.host.Platform)
	if err != nil {
		return "", err
	}
	if got.Version != target.Version || got.File != target.File || got.Size != target.Size {
		return "", errors.New("重建的安装包与检测到的版本不符")
	}
	if method == "" {
		method = update.DeltaMethod
	}
	return method, nil
}

// rememberBase keeps the verified installer of the version being installed so
// the next release can be delivered incrementally. Hard links avoid a second
// copy of a 35 MB installer; any failure only costs the next delta.
func (c *Controller) rememberBase(dir string, target *update.Candidate) {
	dst := filepath.Join(c.cache, "base-"+target.Version)
	if got, err := c.verify(dst, c.host.Platform); err == nil && got.Version == target.Version {
		return
	}
	stage := dst + ".tmp"
	os.RemoveAll(stage)
	if err := os.MkdirAll(stage, 0700); err != nil {
		return
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		os.RemoveAll(stage)
		return
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		src, name := filepath.Join(dir, e.Name()), filepath.Join(stage, e.Name())
		if os.Link(src, name) == nil {
			continue
		}
		data, readErr := os.ReadFile(src)
		if readErr != nil || os.WriteFile(name, data, 0600) != nil {
			os.RemoveAll(stage)
			return
		}
	}
	if got, err := c.verify(stage, c.host.Platform); err != nil || got.Version != target.Version {
		os.RemoveAll(stage)
		return
	}
	os.RemoveAll(dst)
	if os.Rename(stage, dst) != nil {
		os.RemoveAll(stage)
		return
	}
	// Keep the base of the installed version (still needed if this install is
	// rolled back) and the new one. Older bases expire after 30 days so a long
	// update history cannot grow without bound.
	keep := map[string]bool{filepath.Base(dst): true, "base-" + c.host.Version: true}
	entries, _ = os.ReadDir(c.cache)
	for _, e := range entries {
		if !e.IsDir() || !strings.HasPrefix(e.Name(), "base-") || keep[e.Name()] {
			continue
		}
		info, err := e.Info()
		if err == nil && time.Since(info.ModTime()) > 30*24*time.Hour {
			os.RemoveAll(filepath.Join(c.cache, e.Name()))
		}
	}
}

// speedTracker converts a byte high-water mark into an averaged transfer rate.
func speedTracker(c *Controller) func(int64) {
	last, at := int64(0), time.Now()
	return func(n int64) {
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
	}
}

func (c *Controller) download(ctx context.Context, pkg *update.Candidate, dir, msg string) error {
	c.mu.Lock()
	c.status.Message = msg
	c.status.State = "downloading"
	c.status.Size = pkg.Size
	c.status.Speed = 0
	c.status.Received = 0
	c.mu.Unlock()
	err := c.repo.Download(ctx, pkg, dir, speedTracker(c))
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
