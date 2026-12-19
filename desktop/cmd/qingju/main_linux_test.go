package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"
)

func TestDesktopRoutes(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "index.html"), []byte("local"), 0600); err != nil {
		t.Fatal(err)
	}
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Cookie") != "" || r.Header.Get("Range") != "bytes=0-5" {
			t.Error("unexpected forwarded headers")
		}
		w.WriteHeader(http.StatusPartialContent)
	}))
	defer up.Close()
	remote, _ := url.Parse(up.URL)
	site := handler(root, remote)
	for _, test := range []struct {
		path, host, source string
		code               int
	}{
		{"/", address, "", 200},
		{"/", "elsewhere", "", 403},
		{"/api/xnm/raw", address, "https://example.org", 403},
		{"/api/xnm/raw", address, origin, 206},
		{"/media/bunny.mp4", address, "", 206},
		{"/posters/tv123abc.webp", address, "", 206},
		{"/media/other.mp4", address, "", 404},
	} {
		req := httptest.NewRequest(http.MethodGet, test.path, nil)
		req.Host = test.host
		req.Header.Set("Origin", test.source)
		req.Header.Set("Cookie", "demo=1")
		req.Header.Set("Range", "bytes=0-5")
		if test.path == "/" {
			req.Header.Del("Range")
			req.Header.Set("If-Modified-Since", "Wed, 01 Jan 2098 00:00:00 GMT")
		}
		w := httptest.NewRecorder()
		site.ServeHTTP(w, req)
		if w.Code != test.code {
			t.Errorf("%v: got %d", test, w.Code)
		}
	}
}
