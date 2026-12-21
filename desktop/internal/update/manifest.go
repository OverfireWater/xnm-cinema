package update

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

const (
	versionFile   = "version.txt"
	notesFile     = "CHANGELOG.md"
	manifestFile  = "update.json"
	signatureFile = "update.json.sig"
	maxPackage    = 4 << 30
	maxDelta      = 1 << 30
)

var documents = []struct {
	name  string
	limit int64
}{
	{manifestFile, 32 << 10}, {signatureFile, 256}, {versionFile, 128}, {notesFile, 256 << 10},
}

type materials map[string][]byte

const project = "xnm-cinema"
const channel = "adfree"

func architecture(p string) string {
	if p == "windows" {
		return "x64"
	}
	return "amd64"
}

type manifest struct {
	Project     string              `json:"project"`
	Channel     string              `json:"channel"`
	Tag         string              `json:"tag"`
	Schema      int                 `json:"schema"`
	Version     string              `json:"version"`
	VersionHash string              `json:"version_sha256"`
	NotesHash   string              `json:"changelog_sha256"`
	Platforms   map[string]artifact `json:"platforms"`
}

type artifact struct {
	Arch    string       `json:"arch"`
	Version string       `json:"version"`
	File    string       `json:"file"`
	Size    int64        `json:"size"`
	SHA256  string       `json:"sha256"`
	Deltas  []deltaEntry `json:"deltas,omitempty"`
}

// deltaEntry describes a patch that upgrades an already installed version
// directly to the artifact version. It is covered by the manifest signature.
type deltaEntry struct {
	From   string `json:"from"`
	File   string `json:"file"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}

// Ordering is numeric even when a component crosses a power of ten.
type number [4]uint32

func parseVersion(s, platform string) (number, error) {
	var n number
	invalid := fmt.Errorf("无效的平台或版本 %q %q", platform, s)
	base, revision, hasRev := strings.Cut(s, "-")
	fields := strings.Split(base, ".")
	if len(fields) != 3 || (platform != "windows" && platform != "linux") || (hasRev && (platform != "linux" || revision == "0")) {
		return n, invalid
	}
	if hasRev {
		fields = append(fields, revision)
	}
	for i, part := range fields {
		value, err := strconv.ParseUint(part, 10, 32)
		if err != nil || strconv.FormatUint(value, 10) != part {
			return n, invalid
		}
		n[i] = uint32(value)
	}
	return n, nil
}
func (a number) compare(b number) int { return slices.Compare(a[:], b[:]) }
func fileName(platform, version string) string {
	if platform == "windows" {
		return "qingju_" + version + "_windows_x64_setup.exe"
	}
	return "qingju_" + version + "_amd64.deb"
}

// DeltaFileName returns the canonical patch name that upgrades from to the
// target version on the given platform.
func DeltaFileName(platform, from, to string) string {
	return "qingju_" + from + "_to_" + to + "_" + architecture(platform) + ".qjpatch"
}

// PackageVersion returns the platform and version encoded in a canonical
// installer filename.
func PackageVersion(name string) (platform, version string, err error) {
	base := filepath.Base(name)
	for _, p := range []string{"windows", "linux"} {
		prefix := "qingju_"
		suffix := "_windows_x64_setup.exe"
		if p == "linux" {
			suffix = "_amd64.deb"
		}
		if !strings.HasPrefix(base, prefix) || !strings.HasSuffix(base, suffix) || len(base) <= len(prefix)+len(suffix) {
			continue
		}
		v := base[len(prefix) : len(base)-len(suffix)]
		n, perr := parseVersion(v, p)
		if perr != nil || (p == "linux" && n[3] == 0) || fileName(p, v) != base {
			return "", "", fmt.Errorf("安装包文件名无效 %s", base)
		}
		return p, v, nil
	}
	return "", "", fmt.Errorf("安装包文件名无效 %s", base)
}

// parseDeltaName splits a canonical patch filename into from, to and arch.
func parseDeltaName(name string) (from, to, arch string, ok bool) {
	if !strings.HasPrefix(name, "qingju_") || !strings.HasSuffix(name, ".qjpatch") {
		return "", "", "", false
	}
	mid := strings.TrimSuffix(strings.TrimPrefix(name, "qingju_"), ".qjpatch")
	parts := strings.Split(mid, "_to_")
	if len(parts) != 2 {
		return "", "", "", false
	}
	from, rest := parts[0], parts[1]
	i := strings.LastIndex(rest, "_")
	if i <= 0 || i == len(rest)-1 {
		return "", "", "", false
	}
	to, arch = rest[:i], rest[i+1:]
	if from == "" || to == "" || (arch != "x64" && arch != "amd64") {
		return "", "", "", false
	}
	return from, to, arch, true
}

// CompareVersions compares two versions of the same platform numerically.
func CompareVersions(platform, a, b string) (int, error) {
	x, err := parseVersion(a, platform)
	if err != nil {
		return 0, err
	}
	y, err := parseVersion(b, platform)
	if err != nil {
		return 0, err
	}
	return x.compare(y), nil
}

// verifyDeltas checks that every delta entry names a canonical patch from a
// strictly older version of the same platform, with a bounded size and digest.
func verifyDeltas(platform string, target number, targetVersion string, deltas []deltaEntry) error {
	seen := make(map[string]bool, len(deltas))
	for _, d := range deltas {
		if d.From == "" || seen[d.From] {
			return fmt.Errorf("%s 增量补丁来源版本为空或重复", platform)
		}
		seen[d.From] = true
		n, err := parseVersion(d.From, platform)
		if err != nil || (platform == "linux" && n[3] == 0) || n.compare(target) >= 0 {
			return fmt.Errorf("%s 增量补丁来源版本无效 %q", platform, d.From)
		}
		sum, hashErr := hex.DecodeString(d.SHA256)
		if d.File != DeltaFileName(platform, d.From, targetVersion) || d.Size <= 0 || d.Size > maxDelta ||
			hashErr != nil || len(sum) != sha256.Size || d.SHA256 != strings.ToLower(d.SHA256) {
			return fmt.Errorf("%s 增量补丁清单无效", platform)
		}
	}
	return nil
}

func digest(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }
func (m materials) sourceVersion() (string, error) {
	base := strings.TrimSuffix(strings.TrimSuffix(string(m[versionFile]), "\n"), "\r")
	if _, err := parseVersion(base, "windows"); err != nil {
		return "", err
	}
	if notes := m[notesFile]; !utf8.Valid(notes) || len(bytes.TrimSpace(notes)) == 0 || bytes.IndexByte(notes, 0) >= 0 {
		return "", errors.New("更新日志为空或编码错误")
	}
	return base, nil
}

func (m materials) verify(platform string) (*Candidate, error) {
	pub, err := base64.StdEncoding.DecodeString(publicKey())
	if err != nil || len(pub) != ed25519.PublicKeySize {
		return nil, errors.New("发行公钥无效")
	}
	sig, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(m[signatureFile])))
	if err != nil || !ed25519.Verify(pub, m[manifestFile], sig) {
		return nil, errors.New("更新清单签名校验失败")
	}
	var doc manifest
	if err = json.Unmarshal(m[manifestFile], &doc); err != nil {
		return nil, err
	}
	base, err := m.sourceVersion()
	if err != nil {
		return nil, err
	}
	if doc.Schema != 1 || doc.Project != project || doc.Channel != channel || doc.Tag != tagFor(base) {
		return nil, errors.New("签名清单的项目、渠道或标签错误")
	}
	if doc.Version != base || doc.VersionHash != digest(m[versionFile]) || doc.NotesHash != digest(m[notesFile]) {
		return nil, errors.New("版本或更新日志与签名清单不符")
	}
	if len(doc.Platforms) != 2 {
		return nil, errors.New("发行平台不完整")
	}
	for _, p := range []string{"windows", "linux"} {
		a := doc.Platforms[p]
		n, err := parseVersion(a.Version, p)
		sum, hashErr := hex.DecodeString(a.SHA256)
		if err != nil || strings.SplitN(a.Version, "-", 2)[0] != base || (p == "linux" && n[3] == 0) ||
			a.Arch != architecture(p) || a.File != fileName(p, a.Version) || a.Size <= 0 || a.Size > maxPackage ||
			hashErr != nil || len(sum) != sha256.Size || a.SHA256 != strings.ToLower(a.SHA256) {
			return nil, fmt.Errorf("%s 安装包清单无效", p)
		}
		if err = verifyDeltas(p, n, a.Version, a.Deltas); err != nil {
			return nil, err
		}
	}
	a, ok := doc.Platforms[platform]
	if !ok {
		return nil, errors.New("不支持的发行平台")
	}
	return &Candidate{Version: a.Version, File: a.File, Size: a.Size, Notes: string(m[notesFile]), platform: platform, hash: a.SHA256, materials: m}, nil
}

// deltas returns the delta entries of an already verified manifest for platform.
func (m materials) deltas(platform string) ([]deltaEntry, error) {
	var doc manifest
	if err := json.Unmarshal(m[manifestFile], &doc); err != nil {
		return nil, err
	}
	a, ok := doc.Platforms[platform]
	if !ok {
		return nil, errors.New("不支持的发行平台")
	}
	return a.Deltas, nil
}

func regular(path string, limit int64) (*os.File, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > limit {
		return nil, fmt.Errorf("文件类型或大小无效 %s", filepath.Base(path))
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	actual, err := f.Stat()
	if err != nil || !os.SameFile(info, actual) {
		f.Close()
		return nil, fmt.Errorf("读取时文件已更换 %s", filepath.Base(path))
	}
	return f, nil
}
func readLimited(r io.Reader, limit int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit || len(data) == 0 {
		return nil, errors.New("文件为空或超过大小限制")
	}
	return data, nil
}
func readMaterials(dir string, sourceOnly bool) (materials, error) {
	m := materials{}
	for _, d := range documents {
		if sourceOnly && d.name != versionFile && d.name != notesFile {
			continue
		}
		f, err := regular(filepath.Join(dir, d.name), d.limit)
		if err != nil {
			return nil, err
		}
		m[d.name], err = readLimited(f, d.limit)
		f.Close()
		if err != nil {
			return nil, err
		}
	}
	return m, nil
}
func hashPackage(path string) (int64, string, error) {
	f, err := regular(path, maxPackage)
	if err != nil {
		return 0, "", err
	}
	defer f.Close()
	h := sha256.New()
	size, err := io.Copy(h, io.LimitReader(f, maxPackage+1))
	if err != nil {
		return 0, "", err
	}
	if size == 0 || size > maxPackage {
		return 0, "", errors.New("安装包大小无效")
	}
	return size, hex.EncodeToString(h.Sum(nil)), nil
}

// VerifyDir independently checks the signed documents and the full selected installer.
func VerifyDir(dir, platform string) (*Candidate, error) {
	m, err := readMaterials(dir, false)
	if err != nil {
		return nil, err
	}
	c, err := m.verify(platform)
	if err != nil {
		return nil, err
	}
	size, hash, err := hashPackage(filepath.Join(dir, c.File))
	if err != nil {
		return nil, err
	}
	if size != c.Size || hash != c.hash {
		return nil, errors.New("安装包大小或 SHA-256 校验失败")
	}
	return c, nil
}
