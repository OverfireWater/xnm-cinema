//go:build qingju_testkey

package update

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

const testTag = "v2.4.10-adfree"
const exe = "qingju_2.4.10_windows_x64_setup.exe"
const deb = "qingju_2.4.10-2_amd64.deb"

type fixture struct {
	key   ed25519.PrivateKey
	files map[string][]byte
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	pub, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	old := testPublicKey
	t.Cleanup(func() { testPublicKey = old })
	testPublicKey = base64.StdEncoding.EncodeToString(pub)
	files := map[string][]byte{versionFile: []byte("2.4.10\n"), notesFile: []byte("测试带中文的日志\n"), exe: bytes.Repeat([]byte("exe"), 100000), deb: bytes.Repeat([]byte("deb"), 100000)}
	dir := t.TempDir()
	for name, data := range files {
		if err = os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err = SignDir(key, dir, dir, dir); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{manifestFile, signatureFile} {
		files[name], err = os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
	}
	return &fixture{key, files}
}
func (f *fixture) client(t *testing.T, change func(string, *http.Response)) *Client {
	t.Helper()
	return &Client{transport: roundTrip(func(req *http.Request) (*http.Response, error) {
		if req.Method != "GET" || req.URL.Scheme != "https" || req.Header.Get("Authorization") != "" || req.Header.Get("Cookie") != "" || req.URL.User != nil {
			t.Error("non-public request")
		}
		url := req.URL.String()
		for i, r := range mirrors {
			var data []byte
			switch {
			case url == r.releases+"?page=1&per_page=100":
				rel := release{Tag: testTag}
				for _, name := range []string{exe, deb} {
					a := asset{Name: name, URL: r.downloads + testTag + "/" + name}
					if i == 0 {
						a.Size = int64(len(f.files[name]))
						a.State = "uploaded"
					}
					rel.Assets = append(rel.Assets, a)
				}
				rel.Assets = append(rel.Assets, asset{Name: "source.zip"})
				data = marshal([]release{{Tag: "v2.4.9-adfree"}, rel, {Tag: "v2.5.1-adfree", Prerelease: true}, {Tag: "v2.4.1-adfree"}})
			case strings.HasPrefix(url, r.raw+testTag+"/"):
				data = f.files[strings.TrimPrefix(url, r.raw+testTag+"/")]
			case strings.HasPrefix(url, r.downloads+testTag+"/"):
				data = f.files[strings.TrimPrefix(url, r.downloads+testTag+"/")]
			default:
				continue
			}
			if data == nil {
				t.Error("unexpected URL", url)
			}
			resp := response(200, data)
			if change != nil {
				change(url, resp)
			}
			return resp, nil
		}
		t.Error("unexpected URL", url)
		return response(404, nil), nil
	})}
}
func TestSignedRoundTrip(t *testing.T) {
	f := newFixture(t)
	c := f.client(t, nil)
	for _, test := range []struct{ p, old, v, file string }{{"windows", "2.4.9", "2.4.10", exe}, {"linux", "2.4.10-1", "2.4.10-2", deb}} {
		got, err := c.Check(t.Context(), test.old, test.p)
		if err != nil {
			t.Fatal(err)
		}
		if got.Version != test.v || got.File != test.file || got.Notes != string(f.files[notesFile]) || got.Size != int64(len(f.files[test.file])) || len(got.sources) != 2 {
			t.Fatal("wrong selection")
		}
		if next, err := c.Check(t.Context(), test.v, test.p); err != nil || next != nil {
			t.Fatal(next, err)
		}
		exact, err := c.Exact(t.Context(), test.v, test.p)
		if err != nil || exact.File != test.file {
			t.Fatal(err)
		}
		dir := t.TempDir()
		var last int64
		err = c.Download(t.Context(), got, dir, func(n int64) {
			if n <= last || n > got.Size {
				t.Error("progress", n)
			}
			last = n
		})
		if err != nil || last != got.Size {
			t.Fatal(last, err)
		}
		verified, err := VerifyDir(dir, test.p)
		if err != nil || verified.Version != got.Version {
			t.Fatal(err)
		}
		for _, name := range []string{test.file, manifestFile, signatureFile, versionFile, notesFile} {
			path := filepath.Join(dir, name)
			corrupt := bytes.Clone(f.files[name])
			corrupt[0] ^= 1
			if err = os.WriteFile(path, corrupt, 0600); err != nil {
				t.Fatal(err)
			}
			if _, err = VerifyDir(dir, test.p); err == nil {
				t.Errorf("accepted modified %s", name)
			}
			if err = os.WriteFile(path, f.files[name], 0600); err != nil {
				t.Fatal(err)
			}
		}
		got.File = "../fake"
		if err = c.Download(t.Context(), got, dir, nil); err == nil {
			t.Error("accepted changed filename")
		}
	}
	if _, err := c.Exact(t.Context(), "2.4.10-1", "linux"); err == nil {
		t.Fatal("wrong recovery revision")
	}
}
func TestFailClosed(t *testing.T) {
	f := newFixture(t)
	for _, which := range []string{"missing", "signature", "fork", "notes", "size", "asset", "url", "partial"} {
		t.Run(which, func(t *testing.T) {
			c := f.client(t, func(u string, r *http.Response) {
				if !strings.HasPrefix(u, "https://gitee.com/") {
					return
				}
				switch {
				case which == "missing" && strings.HasSuffix(u, notesFile):
					r.StatusCode = 404
				case which == "partial" && strings.HasSuffix(u, notesFile):
					r.StatusCode = 429
				case (which == "signature" || which == "partial") && strings.HasSuffix(u, signatureFile),
					which == "fork" && strings.HasSuffix(u, manifestFile),
					which == "notes" && strings.HasSuffix(u, notesFile):
					*r = *response(200, []byte("bad"))
				case strings.Contains(u, "/releases?"):
					var list []release
					if err := json.NewDecoder(r.Body).Decode(&list); err != nil {
						t.Error(err)
						return
					}
					switch which {
					case "size":
						list[1].Assets[0].Size = 1
					case "asset":
						list[1].Assets = list[1].Assets[1:]
					case "url":
						list[1].Assets[0].URL = "https://example.invalid/" + exe
					}
					*r = *response(200, marshal(list))
				}
			})
			if got, err := c.Check(t.Context(), "2.4.10", "windows"); err == nil || got != nil {
				t.Error("false latest")
			}
		})
	}
	for _, field := range []string{"project", "channel", "tag", "arch", "file", "version"} {
		var doc manifest
		if err := json.Unmarshal(f.files[manifestFile], &doc); err != nil {
			t.Fatal(err)
		}
		a := doc.Platforms["linux"]
		switch field {
		case "project":
			doc.Project = "other"
		case "channel":
			doc.Channel = "beta"
		case "tag":
			doc.Tag = "v2.4.12-adfree"
		case "arch":
			a.Arch = "arm"
		case "file":
			a.File = "../" + deb
		case "version":
			a.Version = "2.4.9-1"
		}
		doc.Platforms["linux"] = a
		data := marshal(doc)
		m := materials{versionFile: f.files[versionFile], notesFile: f.files[notesFile], manifestFile: data, signatureFile: []byte(base64.StdEncoding.EncodeToString(ed25519.Sign(f.key, data)))}
		if _, err := m.verify("windows"); err == nil {
			t.Errorf("accepted bad %s", field)
		}
	}
}
func TestFailoverAndDownloadErrors(t *testing.T) {
	f := newFixture(t)
	c := f.client(t, func(u string, r *http.Response) {
		if strings.HasPrefix(u, mirrors[0].releases) {
			r.StatusCode = 429
		}
	})
	got, err := c.Check(t.Context(), "2.4.1", "windows")
	if err != nil || len(got.sources) != 1 || got.sources[0].name != "Gitee" {
		t.Fatal(err)
	}
	var calls atomic.Int32
	c = f.client(t, func(u string, r *http.Response) {
		if strings.HasPrefix(u, mirrors[0].downloads) {
			if calls.Add(1) == 1 {
				r.Body = io.NopCloser(bytes.NewReader(f.files[exe][:163840]))
			} else {
				r.StatusCode = 503
			}
		}
	})
	got, err = c.Check(t.Context(), "2.4.1", "windows")
	if err != nil {
		t.Fatal(err)
	}
	var last int64
	if err = c.Download(t.Context(), got, t.TempDir(), func(n int64) {
		if n <= last {
			t.Error(n)
		}
		last = n
	}); err != nil || calls.Load() != 2 || last != got.Size {
		t.Fatal(calls.Load(), err)
	}
	for _, which := range []string{"cancel", "oversize", "hash", "redirect"} {
		c = f.client(t, func(u string, r *http.Response) {
			if strings.HasSuffix(u, exe) {
				switch which {
				case "oversize":
					r.ContentLength = -1
					r.Body = io.NopCloser(bytes.NewReader(append(bytes.Clone(f.files[exe]), 42)))
				case "hash":
					r.Body = io.NopCloser(bytes.NewReader(f.files[deb]))
				case "redirect":
					r.StatusCode = 302
					r.Header.Set("Location", "https://example.invalid/file")
				}
			}
		})
		dir := t.TempDir()
		ctx, cancel := context.WithCancel(t.Context())
		err = c.Download(ctx, got, dir, func(n int64) {
			if which == "cancel" {
				cancel()
			}
		})
		cancel()
		if err == nil || (which == "cancel" && !errors.Is(err, context.Canceled)) {
			t.Error(which, err)
		}
		if files, err := os.ReadDir(dir); err != nil || len(files) != 0 {
			t.Fatal("partial file", files, err)
		}
	}
}
