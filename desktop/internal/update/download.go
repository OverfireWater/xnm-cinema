package update

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"

	"xnm/desktop/internal/update/delta"
)

// Download accepts only results from Check or Exact. The progress count is the high
// water mark of installer bytes, so a retry never double counts a prefix.
func (client Client) Download(ctx context.Context, c *Candidate, dir string, progress func(int64)) error {
	if c == nil || len(c.sources) == 0 || dir == "" {
		return errors.New("下载参数无效")
	}
	selected, err := c.materials.verify(c.platform)
	if err != nil {
		return err
	}
	if selected.File != c.File || selected.Version != c.Version || selected.Size != c.Size || selected.Notes != c.Notes {
		return errors.New("更新候选已更改")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".installer-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	var high int64
	var failures []error
	for _, repo := range c.sources {
		address := repo.downloads + tagFor(selected.Version) + "/" + selected.File
		err = client.fetch(ctx, repo, address, true, func(resp *http.Response) error {
			if resp.ContentLength >= 0 && resp.ContentLength != selected.Size {
				return errors.New("安装包响应大小与签名不符")
			}
			if err := f.Truncate(0); err != nil {
				return err
			}
			if _, err := f.Seek(0, io.SeekStart); err != nil {
				return err
			}
			h := sha256.New()
			dst := io.MultiWriter(f, h)
			body := io.LimitReader(networkReader{resp.Body}, selected.Size+1)
			buf := make([]byte, 128<<10)
			var total int64
			for {
				if err := ctx.Err(); err != nil {
					return err
				}
				n, readErr := body.Read(buf)
				total += int64(n)
				if total > selected.Size {
					return errors.New("安装包超过签名大小")
				}
				if n > 0 {
					if _, err := dst.Write(buf[:n]); err != nil {
						return err
					}
					if progress != nil && total > high {
						high = total
						progress(total)
					}
				}
				if readErr == io.EOF {
					break
				}
				if readErr != nil {
					return readErr
				}
			}
			if total != selected.Size {
				return fmt.Errorf("%w: 下载提前中断", errOffline)
			}
			if hex.EncodeToString(h.Sum(nil)) != selected.hash {
				return errors.New("下载包 SHA-256 校验失败")
			}
			return nil
		})
		if err != nil {
			if !errors.Is(err, errOffline) {
				return fmt.Errorf("%s: %w", repo.name, err)
			}
			failures = append(failures, fmt.Errorf("%s: %w", repo.name, err))
			continue
		}
		if err = f.Sync(); err != nil {
			return err
		}
		if err = f.Close(); err != nil {
			return err
		}
		if err = ctx.Err(); err != nil {
			return err
		}
		if err = selected.materials.save(dir); err != nil {
			return err
		}
		return os.Rename(f.Name(), filepath.Join(dir, selected.File))
	}
	return errors.Join(failures...)
}

// DeltaMethod is returned by Delta when the target installer was rebuilt from a
// signed incremental patch instead of downloaded in full.
const DeltaMethod = "增量包更新"

// diskFree is a variable so tests can exercise the low-space path.
var diskFree = freeSpace

var errNoDelta = errors.New("没有匹配当前版本的增量补丁")

// Delta tries to update to c by downloading the signed patch that matches the
// installed version current and applying it to the base installer at basePath.
// On success the rebuilt full installer and the signed metadata are placed in
// dir, exactly as Download would, and method is DeltaMethod. On any failure
// (no matching patch, download, apply, verification or disk space) no partial
// output remains in dir and the caller can fall back to Download.
// progress receives the high-water mark of downloaded patch bytes, so a retry
// or mirror failover never reports a smaller count.
func (client Client) Delta(ctx context.Context, c *Candidate, current, basePath, dir string, progress func(int64)) (method string, err error) {
	if c == nil || len(c.sources) == 0 || dir == "" || basePath == "" || current == "" {
		return "", errors.New("增量下载参数无效")
	}
	selected, err := c.materials.verify(c.platform)
	if err != nil {
		return "", err
	}
	if selected.File != c.File || selected.Version != c.Version || selected.Size != c.Size || selected.Notes != c.Notes {
		return "", errors.New("更新候选已更改")
	}
	if _, err := parseVersion(current, c.platform); err != nil {
		return "", fmt.Errorf("当前版本无效: %w", err)
	}
	deltas, err := selected.materials.deltas(c.platform)
	if err != nil {
		return "", err
	}
	var entry *deltaEntry
	for i := range deltas {
		if deltas[i].From == current {
			entry = &deltas[i]
			break
		}
	}
	if entry == nil {
		return "", errNoDelta
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	base, err := regular(basePath, maxPackage)
	if err != nil {
		return "", fmt.Errorf("基线安装包不可用: %w", err)
	}
	base.Close()
	if err := os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	need := uint64(selected.Size) + uint64(entry.Size) + 16<<20
	if free, spaceErr := diskFree(dir); spaceErr == nil && free < need {
		return "", errors.New("更新缓存磁盘空间不足")
	}
	patchFile, err := os.CreateTemp(dir, ".patch-*")
	if err != nil {
		return "", err
	}
	patchPath := patchFile.Name()
	defer os.Remove(patchPath)
	defer patchFile.Close()
	var high int64
	var failures []error
	downloaded := false
	for _, repo := range c.sources {
		address := repo.downloads + tagFor(selected.Version) + "/" + entry.File
		err = client.fetch(ctx, repo, address, true, func(resp *http.Response) error {
			if resp.ContentLength >= 0 && resp.ContentLength != entry.Size {
				return errors.New("增量补丁响应大小与签名不符")
			}
			if err := patchFile.Truncate(0); err != nil {
				return err
			}
			if _, err := patchFile.Seek(0, io.SeekStart); err != nil {
				return err
			}
			h := sha256.New()
			dst := io.MultiWriter(patchFile, h)
			body := io.LimitReader(networkReader{resp.Body}, entry.Size+1)
			buf := make([]byte, 128<<10)
			var total int64
			for {
				if err := ctx.Err(); err != nil {
					return err
				}
				n, readErr := body.Read(buf)
				total += int64(n)
				if total > entry.Size {
					return errors.New("增量补丁超过签名大小")
				}
				if n > 0 {
					if _, err := dst.Write(buf[:n]); err != nil {
						return err
					}
					if progress != nil && total > high {
						high = total
						progress(total)
					}
				}
				if readErr == io.EOF {
					break
				}
				if readErr != nil {
					return readErr
				}
			}
			if total != entry.Size {
				return fmt.Errorf("%w: 增量补丁下载提前中断", errOffline)
			}
			if hex.EncodeToString(h.Sum(nil)) != entry.SHA256 {
				return errors.New("增量补丁 SHA-256 校验失败")
			}
			return nil
		})
		if err != nil {
			if !errors.Is(err, errOffline) {
				return "", fmt.Errorf("%s: %w", repo.name, err)
			}
			failures = append(failures, fmt.Errorf("%s: %w", repo.name, err))
			continue
		}
		downloaded = true
		break
	}
	if !downloaded {
		return "", errors.Join(failures...)
	}
	if err := patchFile.Sync(); err != nil {
		return "", err
	}
	if err := patchFile.Close(); err != nil {
		return "", err
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	// Reserve a temporary target path in dir; ApplyFile writes to its own temp
	// file and renames into this path only after verifying the target hash.
	tmp, err := os.CreateTemp(dir, ".installer-*")
	if err != nil {
		return "", err
	}
	targetPath := tmp.Name()
	tmp.Close()
	if err := os.Remove(targetPath); err != nil {
		return "", err
	}
	defer os.Remove(targetPath)
	if err := delta.ApplyFile(basePath, patchPath, targetPath); err != nil {
		return "", err
	}
	size, sum, err := hashPackage(targetPath)
	if err != nil {
		return "", err
	}
	if size != selected.Size || sum != selected.hash {
		return "", errors.New("增量重建结果与签名安装包不符")
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if err := selected.materials.save(dir); err != nil {
		return "", err
	}
	if err := os.Rename(targetPath, filepath.Join(dir, selected.File)); err != nil {
		return "", err
	}
	return DeltaMethod, nil
}
