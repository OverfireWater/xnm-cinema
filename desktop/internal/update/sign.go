package update

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// SignDir signs raw bytes so mirrors must preserve line endings and encoding.
func SignDir(key ed25519.PrivateKey, source, packages, out string) error {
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
		doc.Platforms[p] = artifact{Arch: architecture(p), Version: v, File: name, Size: size, SHA256: sum}
	}
	data, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return err
	}
	m[manifestFile] = append(data, '\n')
	m[signatureFile] = []byte(base64.StdEncoding.EncodeToString(ed25519.Sign(key, m[manifestFile])) + "\n")
	return m.save(out)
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
