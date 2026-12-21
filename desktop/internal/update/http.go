package update

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type repository struct {
	name, releases, raw, downloads string
	attachmentHosts                []string
}

var mirrors = []repository{
	{"GitHub", "https://api.github.com/repos/OverfireWater/xnm-cinema/releases", "https://raw.githubusercontent.com/OverfireWater/xnm-cinema/", "https://github.com/OverfireWater/xnm-cinema/releases/download/", []string{"github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com", "github-releases.githubusercontent.com"}},
	{"Gitee", "https://gitee.com/api/v5/repos/kz_y/xnm-cinema/releases", "https://gitee.com/kz_y/xnm-cinema/raw/", "https://gitee.com/kz_y/xnm-cinema/releases/download/", []string{"gitee.com", "foruda.gitee.com", "attach.gitee.com"}},
}

var (
	errOffline  = errors.New("来源暂不可用")
	errRedirect = errors.New("发行下载重定向地址不可信")
)

// Only installer requests may follow redirects to an attachment CDN. Raw files
// and release listings must remain at the requested repository and tag.
func (r repository) redirects(attachment bool) func(*http.Request, []*http.Request) error {
	return func(req *http.Request, via []*http.Request) error {
		u := req.URL
		if len(via) >= 6 || u.Scheme != "https" || u.User != nil || (u.Port() != "" && u.Port() != "443") {
			return errRedirect
		}
		if attachment {
			for _, h := range r.attachmentHosts {
				if u.Hostname() == h {
					return nil
				}
			}
		} else if original := via[0].URL; u.EscapedPath() == original.EscapedPath() {
			if u.Host == original.Host && u.RawQuery == original.RawQuery {
				return nil
			}
			// Gitee issues a temporary query signature for raw tag files only.
			if original.Host == "gitee.com" && strings.HasPrefix(original.String(), r.raw) && u.Host == "raw.giteeusercontent.com" {
				return nil
			}
		}
		return errRedirect
	}
}

// Retry only transport failures, never an integrity error. Avoid echoing a
// temporary signed CDN URL in an error returned to the UI.
func (c Client) fetch(ctx context.Context, repo repository, address string, attachment bool, read func(*http.Response) error) error {
	// Two attempts of five seconds keep a full check (listing plus four
	// documents) inside the caller's budget even when one mirror is slow.
	timeout := 5 * time.Second
	if attachment {
		timeout = 15 * time.Minute
	}
	client := http.Client{Transport: c.transport, Timeout: timeout, CheckRedirect: repo.redirects(attachment)}
	var problem error
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(250 * time.Millisecond):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
		if err != nil {
			return err
		}
		req.Header.Set("Accept-Encoding", "identity")
		req.Header.Set("User-Agent", "QingJu-Desktop-Update")
		resp, err := client.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if errors.Is(err, errRedirect) {
				return errRedirect
			}
			var uerr *url.Error
			if errors.As(err, &uerr) {
				err = uerr.Err
			}
			problem = err
			continue
		}
		status := resp.StatusCode
		if status != http.StatusOK {
			resp.Body.Close()
			problem = fmt.Errorf("HTTP %d", status)
			switch {
			case status == http.StatusTooManyRequests || status == http.StatusForbidden || status == http.StatusUnauthorized:
				return fmt.Errorf("%w (%v)", errOffline, problem)
			case status == http.StatusRequestTimeout || status >= 500:
				continue
			default:
				return problem
			}
		}
		err = read(resp)
		resp.Body.Close()
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if !errors.Is(err, errOffline) {
			return err
		}
		problem = err
	}
	return fmt.Errorf("%w (%v)", errOffline, problem)
}

// Keep protocol/size errors separate from an interrupted network stream.
type networkReader struct{ io.Reader }

func (r networkReader) Read(b []byte) (int, error) {
	n, err := r.Reader.Read(b)
	if err != nil && err != io.EOF {
		err = fmt.Errorf("%w (%v)", errOffline, err)
	}
	return n, err
}
func (c Client) get(ctx context.Context, r repository, address string, max int64) ([]byte, error) {
	var data []byte
	err := c.fetch(ctx, r, address, false, func(resp *http.Response) error {
		var err error
		data, err = readLimited(networkReader{resp.Body}, max)
		return err
	})
	return data, err
}
