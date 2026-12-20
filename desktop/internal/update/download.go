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
