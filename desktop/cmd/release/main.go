// Command release creates and verifies signed QingJu desktop releases.
package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"xnm/desktop/internal/update"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run(args []string) error {
	if len(args) == 0 {
		return errors.New("用法: release keygen|sign|check|verify")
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
		out := fs.String("out", "", "签名材料输出目录")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if *key == "" || *source == "" || *packages == "" || *out == "" || fs.NArg() != 0 {
			return errors.New("用法: release sign -key DIR/private.key -source ROOT -packages PKGS -out OUT")
		}
		raw, err := os.ReadFile(*key)
		if err != nil {
			return err
		}
		private, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw)))
		if err != nil {
			return errors.New("发行私钥编码错误")
		}
		return update.SignDir(private, *source, *packages, *out)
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
