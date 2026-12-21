package desktopupdate

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"
	"xnm/desktop/internal/update"
)

type fakeRepo struct {
	calls      int
	deltaCalls int
	deltaErr   error
	block      chan struct{}
	// check overrides the default candidate when set.
	check func(ctx context.Context, current, platform string) (*update.Candidate, error)
}

func (f *fakeRepo) Check(ctx context.Context, current, platform string) (*update.Candidate, error) {
	if f.check != nil {
		return f.check(ctx, current, platform)
	}
	return &update.Candidate{File: "new", Size: 128, Version: "2.4.3-1", Notes: "test"}, nil
}
func (f *fakeRepo) Delta(ctx context.Context, p *update.Candidate, current, base, dir string, progress func(int64)) (string, error) {
	f.deltaCalls++
	if _, err := os.Stat(base); err != nil {
		return "", err
	}
	if f.deltaErr != nil {
		return "", f.deltaErr
	}
	progress(16)
	if err := os.WriteFile(filepath.Join(dir, p.File), make([]byte, 128), 0600); err != nil {
		return "", err
	}
	return update.DeltaMethod, nil
}
func (f *fakeRepo) Exact(context.Context, string, string) (*update.Candidate, error) {
	f.calls++
	return &update.Candidate{File: "old", Size: 128, Version: "2.4.2-1"}, nil
}
func (f *fakeRepo) Download(ctx context.Context, p *update.Candidate, dir string, progress func(int64)) error {
	progress(50)
	if f.block != nil && p.File == "new" {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-f.block:
		}
	}
	progress(128)
	return os.WriteFile(filepath.Join(dir, p.File), make([]byte, 128), 0600)
}
func testController(t *testing.T) (*Controller, *fakeRepo) {
	t.Helper()
	base := t.TempDir()
	t.Setenv("XDG_CACHE_HOME", base)
	t.Setenv("XDG_CONFIG_HOME", base)
	c, err := New(Host{Platform: "linux", Version: "2.4.2-1", Ready: func() {}, Result: func() string { return "" }, Quit: func() { t.Error("unexpected quit") }, Launch: func(string, string) error { return errors.New("handoff") }})
	if err != nil {
		t.Fatal(err)
	}
	fake := &fakeRepo{}
	c.repo = fake
	c.verify = func(dir, p string) (*update.Candidate, error) {
		for _, n := range []string{"old", "new"} {
			if _, err := os.Stat(filepath.Join(dir, n)); err == nil {
				if n == "old" {
					return &update.Candidate{File: n, Size: 128, Version: "2.4.2-1"}, nil
				}
				return fake.Check(t.Context(), "", p)
			}
		}
		return nil, os.ErrNotExist
	}
	return c, fake
}
func waitStatus(t *testing.T, c *Controller, state string) Status {
	t.Helper()
	until := time.Now().Add(3 * time.Second)
	for {
		r, err := c.Action("status")
		if err != nil {
			t.Fatal(err)
		}
		if r.State == state {
			return r
		}
		if time.Now().After(until) {
			t.Fatalf("wait %s: %+v", state, r)
		}
		time.Sleep(5 * time.Millisecond)
	}
}
func TestCancelRetryAndHandoff(t *testing.T) {
	c, f := testController(t)
	f.block = make(chan struct{})
	c.Action("ready")
	waitStatus(t, c, "available")
	c.Action("start")
	c.Action("start")
	deadline := time.Now().Add(3 * time.Second)
	for {
		r, _ := c.Action("status")
		if r.Received == 50 && r.Message == "" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("no progress: %+v", r)
		}
		time.Sleep(5 * time.Millisecond)
	}
	c.Action("cancel")
	waitStatus(t, c, "cancelled")
	close(f.block)
	c.Action("start")
	if !strings.Contains(waitStatus(t, c, "error").Error, "handoff") {
		t.Fatal("missing handoff error")
	}
	if matches, _ := filepath.Glob(filepath.Join(c.cache, "incoming-*")); len(matches) > 0 {
		t.Fatal(matches)
	}
	quit := make(chan bool, 1)
	c.host.Quit = func() { quit <- true }
	c.host.Launch = func(dir, old string) error {
		if _, err := os.Stat(filepath.Join(old, "old")); err != nil {
			return err
		}
		_, err := os.Stat(filepath.Join(dir, "new"))
		return err
	}
	c.Action("start")
	select {
	case <-quit:
	case <-time.After(3 * time.Second):
		t.Fatal("no quit after confirmed handoff")
	}
	if f.calls != 1 {
		t.Fatal("rollback cache not reused")
	}
}
func TestRestrictedBridgeAndAutoCheck(t *testing.T) {
	c, _ := testController(t)
	const addr = "127.0.0.1:38157"
	h, js := c.Bridge(addr, http.NotFoundHandler())
	key := regexp.MustCompile(`[a-f0-9]{64}`).FindString(js)
	send := func(origin, auth, action string, want int) {
		req := httptest.NewRequest("POST", "http://"+addr+"/__qingju/update", strings.NewReader(action))
		req.Header.Set("Origin", origin)
		req.Header.Set("X-QingJu", auth)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %d", action, w.Code)
		}
	}
	origin := "http://" + addr
	send(origin, "", "check", 403)
	send("https://example.org", key, "start", 403)
	send(origin, key, "https://bad.url", 400)
	send(origin, key, "auto-off", 200)
	send(origin, key, "ready", 200)
	if waitStatus(t, c, "idle").Auto {
		t.Fatal("disabled")
	}
	send(origin, key, "check", 200)
	waitStatus(t, c, "available")
	send(origin, key, "auto-on", 200)
	if _, err := os.Stat(c.pref); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}

// A newer check must supersede an in-flight one instead of being ignored, and
// the superseded worker must not write a terminal state for the new request.
func TestCheckSupersedesStaleRequest(t *testing.T) {
	c, f := testController(t)
	firstStarted := make(chan struct{})
	var secondCtx context.Context
	var mu sync.Mutex
	var calls int
	f.check = func(ctx context.Context, _, _ string) (*update.Candidate, error) {
		mu.Lock()
		calls++
		n := calls
		if n == 2 {
			secondCtx = ctx
		}
		mu.Unlock()
		if n == 1 {
			close(firstStarted)
			<-ctx.Done()
			return nil, ctx.Err()
		}
		return nil, errors.New("网络不可用")
	}
	c.Action("ready")
	<-firstStarted
	c.Action("check")
	deadline := time.Now().Add(2 * time.Second)
	for {
		r, _ := c.Action("status")
		if r.State == "error" {
			if !strings.Contains(r.Error, "网络不可用") || !r.Retryable {
				t.Fatalf("unexpected error status %+v", r)
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("retry did not settle: %+v", r)
		}
		time.Sleep(5 * time.Millisecond)
	}
	mu.Lock()
	defer mu.Unlock()
	if secondCtx == nil {
		t.Fatal("second check never ran")
	}
	select {
	case <-secondCtx.Done():
	default:
		t.Fatal("second check context leaked")
	}
}

// Cancelling a check settles to idle and frees the slot so a retry works.
func TestCheckDeadlineReleasesController(t *testing.T) {
	c, f := testController(t)
	started := make(chan struct{})
	f.check = func(ctx context.Context, _, _ string) (*update.Candidate, error) {
		close(started)
		<-ctx.Done()
		return nil, ctx.Err()
	}
	c.Action("ready")
	<-started
	c.Action("cancel")
	deadline := time.Now().Add(2 * time.Second)
	for {
		r, _ := c.Action("status")
		if r.State == "idle" {
			if r.Message == "" {
				t.Fatalf("missing cancel message: %+v", r)
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("cancelled check did not settle: %+v", r)
		}
		time.Sleep(5 * time.Millisecond)
	}
	f.check = func(context.Context, string, string) (*update.Candidate, error) { return nil, nil }
	c.Action("check")
	waitStatus(t, c, "current")
}

func TestCheckRejectedWhileDownloading(t *testing.T) {
	c, f := testController(t)
	f.block = make(chan struct{})
	defer close(f.block)
	c.Action("ready")
	waitStatus(t, c, "available")
	c.Action("start")
	deadline := time.Now().Add(2 * time.Second)
	for {
		r, _ := c.Action("status")
		if r.Received == 50 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("download never started: %+v", r)
		}
		time.Sleep(5 * time.Millisecond)
	}
	if _, err := c.Action("check"); err == nil || !strings.Contains(err.Error(), "下载") {
		t.Fatalf("expected download guard, got %v", err)
	}
	r, _ := c.Action("status")
	if r.State != "downloading" || r.Received != 50 {
		t.Fatalf("download disturbed by check: %+v", r)
	}
	c.Action("cancel")
	waitStatus(t, c, "cancelled")
}

// A published patch is used when a verified base installer is cached, and the
// freshly installed version becomes the base for the next release.
func TestDeltaPreferredAndBaseRemembered(t *testing.T) {
	c, f := testController(t)
	c.deltaReady = func(*update.Candidate, string) bool { return true }
	base := filepath.Join(c.cache, "base-2.4.2-1")
	if err := os.MkdirAll(base, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(base, "old"), make([]byte, 128), 0600); err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{}, 4)
	c.host.Launch = func(dir, backup string) error { return nil }
	c.host.Quit = func() { done <- struct{}{} }
	c.Action("ready")
	waitStatus(t, c, "available")
	c.Action("start")
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("delta install did not finish")
	}
	if f.deltaCalls != 1 {
		t.Fatalf("delta calls %d", f.deltaCalls)
	}
	r, _ := c.Action("status")
	if r.Method != update.DeltaMethod || r.State != "installing" {
		t.Fatalf("unexpected status %+v", r)
	}
	fresh := filepath.Join(c.cache, "base-2.4.3-1")
	if _, err := os.Stat(filepath.Join(fresh, "new")); err != nil {
		t.Fatalf("new base not cached: %v", err)
	}
}

// A broken patch must fall back to the full installer instead of blocking.
func TestDeltaFailureFallsBackToFull(t *testing.T) {
	c, f := testController(t)
	c.deltaReady = func(*update.Candidate, string) bool { return true }
	f.deltaErr = errors.New("补丁损坏")
	base := filepath.Join(c.cache, "base-2.4.2-1")
	if err := os.MkdirAll(base, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(base, "old"), make([]byte, 128), 0600); err != nil {
		t.Fatal(err)
	}
	var dirs []string
	c.host.Launch = func(dir, backup string) error {
		dirs = append(dirs, dir)
		return nil
	}
	done := make(chan struct{}, 4)
	c.host.Quit = func() { done <- struct{}{} }
	c.Action("ready")
	waitStatus(t, c, "available")
	c.Action("start")
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("fallback install did not finish")
	}
	r, _ := c.Action("status")
	if r.Method != "完整包更新" {
		t.Fatalf("expected full fallback, got %+v", r)
	}
	if f.deltaCalls != 1 || len(dirs) != 1 {
		t.Fatalf("delta=%d launches=%d", f.deltaCalls, len(dirs))
	}
	if _, err := os.Stat(filepath.Join(dirs[0], "new")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("incoming dir should be cleaned after handoff")
	}
}
