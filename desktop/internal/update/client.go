// Package update discovers and verifies signed QingJu desktop releases.
package update

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
)

// Client uses only the project's public release endpoints. Its zero value is ready to use.
type Client struct{ transport http.RoundTripper }

// File is a verified basename. Version includes the Debian revision on Linux.
type Candidate struct {
	Version        string
	Size           int64
	Notes          string
	File           string
	platform, hash string
	materials      materials
	sources        []repository
}

// Check also authenticates a release equal to current before reporting up to date.
func (c Client) Check(ctx context.Context, current, platform string) (*Candidate, error) {
	return c.lookup(ctx, current, platform, false)
}

// Exact requires an exact signed recovery version, including the Linux revision.
func (c Client) Exact(ctx context.Context, version, platform string) (*Candidate, error) {
	return c.lookup(ctx, version, platform, true)
}

type asset struct {
	Name  string `json:"name"`
	URL   string `json:"browser_download_url"`
	Size  int64  `json:"size"`
	State string `json:"state"`
}
type release struct {
	Tag        string  `json:"tag_name"`
	Draft      bool    `json:"draft"`
	Prerelease bool    `json:"prerelease"`
	Assets     []asset `json:"assets"`
}

func tagFor(v string) string { base, _, _ := strings.Cut(v, "-"); return "v" + base + "-adfree" }
func (c Client) list(ctx context.Context, r repository) (map[number]release, error) {
	results := map[number]release{}
	for page := 1; page <= 100; page++ {
		address := fmt.Sprintf("%s?page=%d&per_page=100", r.releases, page)
		data, err := c.get(ctx, r, address, 8<<20)
		if err != nil {
			return nil, err
		}
		var releases []release
		if err = json.Unmarshal(data, &releases); err != nil || releases == nil {
			return nil, errors.New("发行列表格式错误")
		}
		for _, rel := range releases {
			v := strings.TrimSuffix(strings.TrimPrefix(rel.Tag, "v"), "-adfree")
			n, err := parseVersion(v, "windows")
			if rel.Draft || rel.Prerelease || err != nil || tagFor(v) != rel.Tag {
				continue
			}
			if n.compare(number{2, 4, 1}) <= 0 {
				continue
			}
			results[n] = rel
		}
		if len(releases) < 100 {
			return results, nil
		}
	}
	return nil, errors.New("发行列表分页过多")
}

type index struct {
	repo     repository
	releases map[number]release
	err      error
}

func (c Client) lookup(ctx context.Context, version, platform string, exact bool) (*Candidate, error) {
	current, err := parseVersion(version, platform)
	if err != nil {
		return nil, err
	}
	if platform == "linux" && current[3] == 0 {
		current[3] = 1
	}
	base := current
	base[3] = 0
	indexes := make([]index, len(mirrors))
	var wg sync.WaitGroup
	for i, repo := range mirrors {
		wg.Go(func() {
			list, err := c.list(ctx, repo)
			indexes[i] = index{repo, list, err}
		})
	}
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	var failures []error
	var versions []number
	for _, idx := range indexes {
		if idx.err != nil {
			failures = append(failures, fmt.Errorf("%s: %w", idx.repo.name, idx.err))
			continue
		}
		for n := range idx.releases {
			if n == base || (!exact && n.compare(base) > 0) {
				versions = append(versions, n)
			}
		}
	}
	if len(failures) == len(indexes) {
		return nil, errors.Join(failures...)
	}
	if len(versions) == 0 {
		if exact {
			return nil, fmt.Errorf("找不到 %s 的可信恢复包", version)
		}
		return nil, nil
	}
	slices.SortFunc(versions, number.compare)
	newest := versions[len(versions)-1]
	// Fetch both mirrors in parallel. A partial network failure on one mirror
	// must not hide a conflicting document already returned by that mirror.
	type bundle struct {
		files materials
		err   error
	}
	bundles := make([]bundle, len(indexes))
	for i, idx := range indexes {
		if rel, ok := idx.releases[newest]; ok {
			wg.Go(func() { bundles[i].files, bundles[i].err = c.metadata(ctx, idx.repo, rel.Tag) })
		}
	}
	wg.Wait()
	var chosen *Candidate
	seen := materials{}
	for i, idx := range indexes {
		rel, ok := idx.releases[newest]
		if !ok {
			continue
		}
		m, err := bundles[i].files, bundles[i].err
		for name, data := range m {
			if old, ok := seen[name]; ok && !bytes.Equal(old, data) {
				return nil, fmt.Errorf("两个发行来源的 %s 不一致", name)
			}
			seen[name] = data
		}
		if err != nil {
			if !errors.Is(err, errOffline) {
				return nil, fmt.Errorf("%s: %w", idx.repo.name, err)
			}
			failures = append(failures, fmt.Errorf("%s: %w", idx.repo.name, err))
			continue
		}
		verified, err := m.verify(platform)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", idx.repo.name, err)
		}
		if tagFor(verified.Version) != rel.Tag {
			return nil, errors.New("签名版本与发行标签不一致")
		}
		if chosen == nil {
			chosen = verified
		}
		chosen.sources = append(chosen.sources, idx.repo)
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if chosen == nil {
		return nil, errors.Join(failures...)
	}
	for _, idx := range indexes {
		if rel, ok := idx.releases[newest]; ok {
			if err := rel.checkAssets(idx.repo, chosen.materials); err != nil {
				return nil, fmt.Errorf("%s: %w", idx.repo.name, err)
			}
		}
	}
	next, _ := parseVersion(chosen.Version, platform)
	if exact && next != current {
		return nil, errors.New("恢复包修订号不一致")
	}
	if !exact && next.compare(current) <= 0 {
		return nil, nil
	}
	return chosen, nil
}

func (c Client) metadata(ctx context.Context, r repository, tag string) (materials, error) {
	m := materials{}
	var wg sync.WaitGroup
	type result struct {
		data []byte
		err  error
	}
	results := make([]result, len(documents))
	for i, d := range documents {
		wg.Go(func() { results[i].data, results[i].err = c.get(ctx, r, r.raw+tag+"/"+d.name, d.limit) })
	}
	wg.Wait()
	var offline error
	for i, d := range documents {
		if err := results[i].err; err != nil {
			err = fmt.Errorf("%s: %w", d.name, err)
			if !errors.Is(err, errOffline) {
				return m, err
			}
			offline = err
			continue
		}
		m[d.name] = results[i].data
	}
	return m, offline
}

// Gitee may omit the name and size, but includes browser_download_url. Never
// follow that field directly: derive the URL from the signed filename and tag.
func (rel release) checkAssets(r repository, m materials) error {
	var doc manifest
	if err := json.Unmarshal(m[manifestFile], &doc); err != nil {
		return err
	}
	for _, pkg := range doc.Platforms {
		want := r.downloads + rel.Tag + "/" + pkg.File
		found := false
		for _, a := range rel.Assets {
			if a.URL != want {
				continue
			}
			if (a.Name != "" && a.Name != pkg.File) || (a.Size != pkg.Size && (r.name == "GitHub" || a.Size != 0)) ||
				(a.State != "" && a.State != "uploaded") || found {
				return fmt.Errorf("发行附件与签名清单不符 %s", pkg.File)
			}
			found = true
		}
		if !found {
			return fmt.Errorf("缺少发行附件 %s", pkg.File)
		}
	}
	return nil
}
