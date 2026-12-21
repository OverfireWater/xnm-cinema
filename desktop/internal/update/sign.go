package update

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"xnm/desktop/internal/update/delta"
)

// SignDir signs raw bytes so mirrors must preserve line endings and encoding.
func SignDir(key ed25519.PrivateKey, source, packages, out string) error {
	return SignDirWithPatches(key, source, packages, "", out)
}

// SignDirWithPatches signs a release like SignDir. When patches is non-empty,
// every qjpatch in that directory that belongs to this release is listed in
// the matching platform's deltas. Each patch is applied once against its base
// installer before signing, so a broken patch never reaches the manifest. The
// patches directory must also contain the base installers under their canonical
// names (for example qingju_2.4.2-1_amd64.deb).
func SignDirWithPatches(key ed25519.PrivateKey, source, packages, patches, out string) error {
	if len(key) != ed25519.PrivateKeySize || !ed25519.NewKeyFromSeed(key.Seed()).Equal(key) {
		return errors.New("发行私钥无效")
	}
	m, err := readMaterials(source, true)
	if err != nil {
		return err
	}
	base, err := m.sourceVersion()
	if err != nil {
		return err
	}
	files, err := os.ReadDir(packages)
	if err != nil {
		return err
	}
	var linux string
	for _, entry := range files {
		name := entry.Name()
		if strings.HasPrefix(name, "qingju_"+base+"-") && strings.HasSuffix(name, "_amd64.deb") {
			v := strings.TrimSuffix(strings.TrimPrefix(name, "qingju_"), "_amd64.deb")
			if _, err := parseVersion(v, "linux"); err != nil {
				return err
			}
			if linux != "" {
				return errors.New("存在多个 Linux 修订版，请仅保留本次发行包")
			}
			linux = v
		}
	}
	if linux == "" {
		return errors.New("缺少 Linux 安装包")
	}
	doc := manifest{
		Project: project, Channel: channel, Tag: tagFor(base),
		Schema: 1, Version: base, VersionHash: digest(m[versionFile]),
		NotesHash: digest(m[notesFile]), Platforms: map[string]artifact{},
	}
	for p, v := range map[string]string{"windows": base, "linux": linux} {
		name := fileName(p, v)
		size, sum, err := hashPackage(filepath.Join(packages, name))
		if err != nil {
			return err
		}
		a := artifact{Arch: architecture(p), Version: v, File: name, Size: size, SHA256: sum}
		if patches != "" {
			a.Deltas, err = verifyPatches(patches, p, v, size, sum)
			if err != nil {
				return err
			}
		}
		doc.Platforms[p] = a
	}
	data, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return err
	}
	m[manifestFile] = append(data, '\n')
	m[signatureFile] = []byte(base64.StdEncoding.EncodeToString(ed25519.Sign(key, m[manifestFile])) + "\n")
	return m.save(out)
}

// verifyPatches lists the patches in dir for platform, checks their metadata
// against the signed artifact and proves each one rebuilds the target package.
func verifyPatches(dir, platform, targetVersion string, targetSize int64, targetHash string) ([]deltaEntry, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	targetNum, err := parseVersion(targetVersion, platform)
	if err != nil {
		return nil, err
	}
	wantHash, err := hexBytes(targetHash)
	if err != nil {
		return nil, err
	}
	var out []deltaEntry
	seen := map[string]bool{}
	for _, entry := range entries {
		name := entry.Name()
		if !strings.HasSuffix(name, ".qjpatch") {
			continue
		}
		from, to, arch, ok := parseDeltaName(name)
		if !ok {
			return nil, fmt.Errorf("增量补丁文件名无效 %s", name)
		}
		if arch != architecture(platform) {
			continue
		}
		if to != targetVersion {
			return nil, fmt.Errorf("增量补丁目标版本与本次发行不符 %s", name)
		}
		fromNum, err := parseVersion(from, platform)
		if err != nil || (platform == "linux" && fromNum[3] == 0) || fromNum.compare(targetNum) >= 0 {
			return nil, fmt.Errorf("增量补丁来源版本无效 %s", name)
		}
		if seen[from] {
			return nil, fmt.Errorf("增量补丁来源版本重复 %s", name)
		}
		seen[from] = true
		path := filepath.Join(dir, name)
		f, err := regular(path, maxDelta)
		if err != nil {
			return nil, err
		}
		data, err := readLimited(f, maxDelta)
		f.Close()
		if err != nil {
			return nil, err
		}
		hdr, err := delta.Inspect(data)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		if hdr.TargetSize != uint64(targetSize) || hdr.TargetSHA256 != wantHash {
			return nil, fmt.Errorf("增量补丁目标与安装包不符 %s", name)
		}
		basePath := filepath.Join(dir, fileName(platform, from))
		_, baseHash, err := hashPackage(basePath)
		if err != nil {
			return nil, fmt.Errorf("缺少基线安装包 %s: %w", fileName(platform, from), err)
		}
		baseSum, err := hexBytes(baseHash)
		if err != nil {
			return nil, err
		}
		if hdr.BaseSHA256 != baseSum {
			return nil, fmt.Errorf("增量补丁基线哈希与 %s 不符", fileName(platform, from))
		}
		work, err := os.MkdirTemp("", "qingju-sign-*")
		if err != nil {
			return nil, err
		}
		restored := filepath.Join(work, "restored")
		err = delta.ApplyFile(basePath, path, restored)
		if err == nil {
			var size int64
			var sum string
			size, sum, err = hashPackage(restored)
			if err == nil && (size != targetSize || sum != targetHash) {
				err = errors.New("重建结果与目标安装包不符")
			}
		}
		os.RemoveAll(work)
		if err != nil {
			return nil, fmt.Errorf("增量补丁验证失败 %s: %w", name, err)
		}
		out = append(out, deltaEntry{From: from, File: name, Size: int64(len(data)), SHA256: digest(data)})
	}
	slices.SortFunc(out, func(a, b deltaEntry) int {
		x, _ := parseVersion(a.From, platform)
		y, _ := parseVersion(b.From, platform)
		return x.compare(y)
	})
	return out, nil
}

func hexBytes(s string) ([sha256.Size]byte, error) {
	var out [sha256.Size]byte
	raw, err := hex.DecodeString(s)
	if err != nil || len(raw) != sha256.Size || s != strings.ToLower(s) {
		return out, errors.New("摘要格式无效")
	}
	copy(out[:], raw)
	return out, nil
}

func (m materials) save(dir string) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	for _, d := range documents {
		f, err := os.CreateTemp(dir, ".metadata-*")
		if err != nil {
			return err
		}
		_, err = f.Write(m[d.name])
		err = errors.Join(err, f.Close())
		if err == nil {
			err = os.Rename(f.Name(), filepath.Join(dir, d.name))
		}
		if err != nil {
			os.Remove(f.Name())
			return err
		}
	}
	return nil
}
