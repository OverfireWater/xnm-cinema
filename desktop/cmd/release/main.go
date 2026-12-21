// Command release creates and verifies signed QingJu desktop releases.
package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"xnm/desktop/internal/update"
	"xnm/desktop/internal/update/delta"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run(args []string) error {
	if len(args) == 0 {
		return errors.New("用法: release keygen|sign|delta|check|verify")
	}
	fs := flag.NewFlagSet(args[0], flag.ContinueOnError)
	switch args[0] {
	case "keygen":
		dir := fs.String("dir", "", "密钥目录")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if *dir == "" || fs.NArg() != 0 {
			return errors.New("用法: release keygen -dir DIR")
		}
		return keygen(*dir)
	case "sign":
		key := fs.String("key", "", "发行私钥文件")
		source := fs.String("source", "", "包含版本及日志的目录")
		packages := fs.String("packages", "", "两个平台的安装包目录")
		patches := fs.String("patches", "", "增量补丁目录（可选，需同时放置对应基线安装包）")
		out := fs.String("out", "", "签名材料输出目录")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if *key == "" || *source == "" || *packages == "" || *out == "" || fs.NArg() != 0 {
			return errors.New("用法: release sign -key DIR/private.key -source ROOT -packages PKGS [-patches DIR] -out OUT")
		}
		raw, err := os.ReadFile(*key)
		if err != nil {
			return err
		}
		private, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw)))
		if err != nil {
			return errors.New("发行私钥编码错误")
		}
		if *patches == "" {
			return update.SignDir(private, *source, *packages, *out)
		}
		return update.SignDirWithPatches(private, *source, *packages, *patches, *out)
	case "delta":
		base := fs.String("base", "", "基线安装包（当前已安装的较低版本）")
		target := fs.String("target", "", "目标安装包（本版本）")
		out := fs.String("out", "", "补丁输出目录")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if *base == "" || *target == "" || *out == "" || fs.NArg() != 0 {
			return errors.New("用法: release delta -base OLD -target NEW -out DIR")
		}
		return makeDelta(*base, *target, *out)
	case "verify", "check":
		platform := fs.String("platform", "", "windows 或 linux")
		dir := fs.String("dir", "", "离线校验目录或可选下载目录")
		var current, exact string
		if args[0] == "check" {
			fs.StringVar(&current, "current", "", "本机版本")
			fs.StringVar(&exact, "exact", "", "指定恢复包版本")
		}
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if (*platform != "windows" && *platform != "linux") || fs.NArg() != 0 {
			return errors.New("请指定 -platform windows 或 -platform linux")
		}
		var c *update.Candidate
		var err error
		if args[0] == "verify" {
			if *dir == "" {
				return errors.New("请指定 -dir")
			}
			c, err = update.VerifyDir(*dir, *platform)
		} else {
			if (current == "") == (exact == "") {
				return errors.New("请指定 -current 或 -exact 之一")
			}
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
			defer cancel()
			client := update.Client{}
			if exact != "" {
				c, err = client.Exact(ctx, exact, *platform)
			} else {
				c, err = client.Check(ctx, current, *platform)
			}
			if err == nil && c != nil && *dir != "" {
				if err = client.Download(ctx, c, *dir, nil); err == nil {
					c, err = update.VerifyDir(*dir, *platform)
				}
			}
		}
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(c)
	default:
		return fmt.Errorf("未知命令 %q", args[0])
	}
}

func keygen(dir string) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return err
	}
	write := func(name string, b []byte, mode os.FileMode) error {
		path := filepath.Join(dir, name)
		f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
		if err != nil {
			return err
		}
		_, err = f.WriteString(base64.StdEncoding.EncodeToString(b) + "\n")
		if err = errors.Join(err, f.Close()); err != nil {
			os.Remove(path)
		}
		return err
	}
	if err = write("private.key", private, 0600); err != nil {
		return err
	}
	if err = write("public.key", public, 0644); err != nil {
		os.Remove(filepath.Join(dir, "private.key"))
		return err
	}
	return nil
}

type deltaReport struct {
	Platform   string `json:"platform"`
	From       string `json:"from"`
	To         string `json:"to"`
	File       string `json:"file"`
	Size       int64  `json:"size"`
	SHA256     string `json:"sha256"`
	BaseSize   int64  `json:"base_size"`
	TargetSize int64  `json:"target_size"`
}

// makeDelta builds one deterministic QJDP1 patch from a lower version to the
// target version, proves that it rebuilds the target byte for byte, and only
// then moves it into outDir.
func makeDelta(basePath, targetPath, outDir string) error {
	basePlatform, baseVersion, err := update.PackageVersion(basePath)
	if err != nil {
		return err
	}
	targetPlatform, targetVersion, err := update.PackageVersion(targetPath)
	if err != nil {
		return err
	}
	if basePlatform != targetPlatform {
		return fmt.Errorf("基线与目标平台不一致: %s / %s", basePlatform, targetPlatform)
	}
	cmp, err := update.CompareVersions(targetPlatform, baseVersion, targetVersion)
	if err != nil {
		return err
	}
	if cmp >= 0 {
		return fmt.Errorf("补丁只能从较低版本生成: %s → %s", baseVersion, targetVersion)
	}
	baseInfo, err := regularPackage(basePath)
	if err != nil {
		return err
	}
	targetInfo, err := regularPackage(targetPath)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(outDir, 0755); err != nil {
		return err
	}
	name := update.DeltaFileName(targetPlatform, baseVersion, targetVersion)
	work, err := os.MkdirTemp(outDir, ".delta-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(work)
	patchPath := filepath.Join(work, name)
	if err := delta.GenerateFile(basePath, targetPath, patchPath); err != nil {
		return err
	}
	restored := filepath.Join(work, "restored")
	if err := delta.ApplyFile(basePath, patchPath, restored); err != nil {
		return fmt.Errorf("增量补丁应用验证失败: %w", err)
	}
	restoredSize, restoredHash, err := hashFile(restored)
	if err != nil {
		return err
	}
	targetSize, targetHash, err := hashFile(targetPath)
	if err != nil {
		return err
	}
	if restoredSize != targetInfo.Size() || restoredSize != targetSize || restoredHash != targetHash {
		return errors.New("增量补丁重建结果与目标安装包不一致")
	}
	finalPath := filepath.Join(outDir, name)
	if err := os.Rename(patchPath, finalPath); err != nil {
		return err
	}
	if err := os.Chmod(finalPath, 0644); err != nil {
		return err
	}
	patchSize, patchHash, err := hashFile(finalPath)
	if err != nil {
		return err
	}
	return json.NewEncoder(os.Stdout).Encode(deltaReport{
		Platform: targetPlatform, From: baseVersion, To: targetVersion, File: name,
		Size: patchSize, SHA256: patchHash, BaseSize: baseInfo.Size(), TargetSize: targetInfo.Size(),
	})
}

func regularPackage(path string) (os.FileInfo, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() <= 0 {
		return nil, fmt.Errorf("安装包类型或大小无效 %s", filepath.Base(path))
	}
	return info, nil
}

func hashFile(path string) (int64, string, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, "", err
	}
	defer f.Close()
	h := sha256.New()
	size, err := io.Copy(h, f)
	if err != nil {
		return 0, "", err
	}
	return size, hex.EncodeToString(h.Sum(nil)), nil
}
