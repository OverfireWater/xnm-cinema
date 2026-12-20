package update

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (r roundTrip) RoundTrip(req *http.Request) (*http.Response, error) { return r(req) }
func response(code int, data []byte) *http.Response {
	return &http.Response{StatusCode: code, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(data)), ContentLength: int64(len(data))}
}
func marshal(value any) []byte {
	data, err := json.Marshal(value)
	if err != nil {
		panic(err)
	}
	return data
}

func TestVersion(t *testing.T) {
	for _, s := range []string{"", "v2.4.1", "02.4.2", "2.4", "2.4.2-0", "2.4.2-01", "2.4.2-x", "2.4.2-1-2", "2.4.2/../../", "2.4.4294967296"} {
		if _, err := parseVersion(s, "linux"); err == nil {
			t.Errorf("unexpected version %q", s)
		}
	}
	if _, err := parseVersion("2.4.2-1", "windows"); err == nil {
		t.Fatal("accepted Windows revision")
	}
	if _, err := parseVersion("2.4.2", "android"); err == nil {
		t.Fatal("accepted unknown platform")
	}
	for _, pair := range [][2]string{{"2.10.0", "2.9.9"}, {"2.4.2-10", "2.4.2-9"}} {
		a, _ := parseVersion(pair[0], "linux")
		b, _ := parseVersion(pair[1], "linux")
		if a.compare(b) <= 0 {
			t.Fatal(pair)
		}
	}
}
func TestLegacyOnlyAndPagination(t *testing.T) {
	c := Client{transport: roundTrip(func(req *http.Request) (*http.Response, error) {
		if strings.HasSuffix(req.URL.Path, "/releases") {
			return response(200, marshal([]release{{Tag: "v2.4.1-adfree"}, {Tag: "v3.0.0-adfree", Draft: true}, {Tag: "v3.0.0-adfree", Prerelease: true}, {Tag: "v3.0.1"}, {Tag: "v3.0.2-adfree-beta"}})), nil
		}
		t.Error("unexpected URL", req.URL)
		return response(404, nil), nil
	})}
	if got, err := c.Check(t.Context(), "2.4.1", "windows"); err != nil || got != nil {
		t.Fatal(got, err)
	}
	if _, err := c.Exact(t.Context(), "2.4.1", "windows"); err == nil {
		t.Fatal("accepted unsigned recovery")
	}
	c.transport = roundTrip(func(req *http.Request) (*http.Response, error) {
		if req.URL.Query().Get("page") == "1" {
			return response(200, marshal(make([]release, 100))), nil
		}
		return response(200, marshal([]release{{Tag: "v2.4.10-adfree"}})), nil
	})
	list, err := c.list(t.Context(), mirrors[0])
	if err != nil || list[number{2, 4, 10}].Tag == "" {
		t.Fatal(list, err)
	}
	c.transport = roundTrip(func(*http.Request) (*http.Response, error) { return response(429, nil), nil })
	if _, err = c.Check(t.Context(), "2.4.1", "windows"); !errors.Is(err, errOffline) {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err = c.Check(ctx, "2.4.1", "windows"); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
func TestRedirects(t *testing.T) {
	for _, test := range []struct {
		repo       int
		attachment bool
		target     string
		ok         bool
	}{
		{0, true, "https://release-assets.githubusercontent.com/package", true},
		{0, true, "https://release-assets.githubusercontent.com.evil.invalid/package", false},
		{0, true, "https://evil.invalid@github.com/package", false},
		{0, true, "https://github.com:4430/package", false},
		{0, true, "http://github.com/package", false},
		{1, true, "https://foruda.gitee.com/package", true},
		{1, true, "https://github.com/package", false},
		{1, false, "https://raw.giteeusercontent.com/kz_y/xnm-cinema/raw/v2.4.2-adfree/update.json?signature=abc", true},
		{1, false, "https://raw.giteeusercontent.com/kz_y/xnm-cinema/raw/main/update.json", false},
	} {
		repo := mirrors[test.repo]
		original := repo.raw + "v2.4.2-adfree/update.json"
		if test.attachment {
			original = repo.downloads + "v2.4.2-adfree/package"
		}
		c := Client{transport: roundTrip(func(req *http.Request) (*http.Response, error) {
			if req.URL.String() == original {
				resp := response(302, nil)
				resp.Header.Set("Location", test.target)
				return resp, nil
			}
			if !test.ok {
				t.Errorf("visited %s", req.URL)
			}
			return response(200, []byte("ok")), nil
		})}
		err := c.fetch(t.Context(), repo, original, test.attachment, func(*http.Response) error { return nil })
		if (err == nil) != test.ok || (!test.ok && !errors.Is(err, errRedirect)) {
			t.Error(fmt.Sprintf("%s: %v", test.target, err))
		}
	}
}
