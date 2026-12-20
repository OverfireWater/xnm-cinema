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
	"testing"
	"time"
	"xnm/desktop/internal/update"
)

type fakeRepo struct {
	calls int
	block chan struct{}
}

func (f *fakeRepo) Check(context.Context, string, string) (*update.Candidate, error) {
	return &update.Candidate{File: "new", Size: 128, Version: "2.4.3-1", Notes: "test"}, nil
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
