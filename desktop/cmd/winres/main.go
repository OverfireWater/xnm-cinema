// Command winres builds an amd64 Windows Go resource object from the product
// icon and version. The host needs no Windows headers or cross C compiler.
package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"unicode/utf16"
)

const lang = 0x0804 // Simplified Chinese

type resource struct {
	kind, id uint16
	data     []byte
}
type buffer struct{ bytes.Buffer }

func (b *buffer) word(values ...uint16) {
	for _, v := range values {
		b.WriteByte(byte(v))
		b.WriteByte(byte(v >> 8))
	}
}
func (b *buffer) dword(values ...uint32) {
	for _, v := range values {
		b.word(uint16(v), uint16(v>>16))
	}
}
func (b *buffer) wide(s string) { b.word(utf16.Encode([]rune(s))...); b.word(0) }
func (b *buffer) align() {
	for b.Len()%4 != 0 {
		b.WriteByte(0)
	}
}

// Each VERSIONINFO child begins on a DWORD boundary. Binary value lengths
// count bytes while string value lengths count UTF-16 code units including NUL.
func block(key string, kind uint16, value []byte, children ...[]byte) []byte {
	var b buffer
	n := len(value)
	if kind == 1 {
		n /= 2
	}
	b.word(0, uint16(n), kind)
	b.wide(key)
	b.align()
	b.Write(value)
	for _, child := range children {
		b.align()
		b.Write(child)
	}
	binary.LittleEndian.PutUint16(b.Bytes(), uint16(b.Len()))
	return b.Bytes()
}
func versionInfo(version, filename string) ([]byte, error) {
	desc := map[string]string{"QingJu.exe": "青橘放映室", "Updater.exe": "青橘放映室更新程序"}[filename]
	if desc == "" {
		return nil, errors.New("无效的资源程序名")
	}
	parts := strings.Split(version, ".")
	if len(parts) != 3 {
		return nil, errors.New("版本号应为 X.Y.Z")
	}
	var v [3]uint32
	for i, s := range parts {
		n, err := strconv.ParseUint(s, 10, 16)
		if err != nil {
			return nil, err
		}
		v[i] = uint32(n)
	}
	ms, ls := v[0]<<16|v[1], v[2]<<16
	var fixed, translation buffer
	fixed.dword(0xfeef04bd, 0x10000, ms, ls, ms, ls, 0x3f, 0, 0x40004, 1, 0, 0, 0)
	translation.word(lang, 1200)
	fields := [][2]string{
		{"CompanyName", "xnm-cinema contributors"}, {"FileDescription", desc}, {"FileVersion", version},
		{"InternalName", strings.TrimSuffix(filename, ".exe")}, {"LegalCopyright", "© 2026 xnm-cinema contributors"},
		{"OriginalFilename", filename}, {"ProductName", "青橘放映室"}, {"ProductVersion", version},
	}
	var entries [][]byte
	for _, field := range fields {
		var s buffer
		s.wide(field[1])
		entries = append(entries, block(field[0], 1, s.Bytes()))
	}
	return block("VS_VERSION_INFO", 0, fixed.Bytes(),
		block("StringFileInfo", 1, nil, block("080404B0", 1, nil, entries...)),
		block("VarFileInfo", 1, nil, block("Translation", 0, translation.Bytes()))), nil
}

func resources(icon []byte, version, name string) ([]resource, error) {
	if len(icon) < 6+7*16 || !bytes.Equal(icon[:6], []byte{0, 0, 1, 0, 7, 0}) {
		return nil, errors.New("图标必须包含七种尺寸")
	}
	sizes := map[byte]bool{16: true, 24: true, 32: true, 48: true, 64: true, 128: true, 0: true}
	var items []resource
	var group buffer
	group.Write(icon[:6])
	for i := 0; i < 7; i++ {
		entry := icon[6+16*i:][:16]
		size := int(binary.LittleEndian.Uint32(entry[8:]))
		off := int(binary.LittleEndian.Uint32(entry[12:]))
		if entry[0] != entry[1] || !sizes[entry[0]] || size <= 0 || off < 118 || off > len(icon)-size {
			return nil, fmt.Errorf("图标条目 %d 错误", i)
		}
		delete(sizes, entry[0])
		id := uint16(i + 1)
		group.Write(entry[:12])
		group.word(id)
		items = append(items, resource{3, id, icon[off : off+size]})
	}
	info, err := versionInfo(version, name)
	if err != nil {
		return nil, err
	}
	return append(items, resource{14, 1, group.Bytes()}, resource{16, 1, info}), nil
}

// Generate binary .res records for windres. This preserves the exact icon
// bytes and Unicode version strings regardless of the build host's locale.
func resFile(items []resource) []byte {
	var b buffer
	b.dword(0, 32, 0xffff, 0xffff, 0, 0, 0, 0)
	for _, it := range items {
		b.dword(uint32(len(it.data)), 32)
		b.word(0xffff, it.kind, 0xffff, it.id)
		b.dword(0)
		b.word(0x1030, lang)
		b.dword(0, 0)
		b.Write(it.data)
		b.align()
	}
	return b.Bytes()
}
func run() error {
	icon := flag.String("icon", "", "产品 ICO")
	version := flag.String("version", "", "X.Y.Z")
	name := flag.String("name", "", "QingJu.exe 或 Updater.exe")
	output := flag.String("out", "", "生成的 .syso 路径")
	backend := flag.String("backend", "auto", "auto、windres 或 go")
	flag.Parse()
	data, err := os.ReadFile(*icon)
	if err != nil {
		return err
	}
	items, err := resources(data, *version, *name)
	if err != nil {
		return err
	}
	tool, err := exec.LookPath("x86_64-w64-mingw32-windres")
	if *backend == "go" || (*backend == "auto" && err != nil) {
		return os.WriteFile(*output, coff(items), 0644)
	}
	if *backend != "auto" && *backend != "windres" {
		return errors.New("无效的资源编译器")
	}
	if err != nil {
		return err
	}
	input, err := os.CreateTemp("", "qingju-*.res")
	if err != nil {
		return err
	}
	defer os.Remove(input.Name())
	_, err = input.Write(resFile(items))
	if err = errors.Join(err, input.Close()); err != nil {
		return err
	}
	cmd := exec.Command(tool, "-J", "res", "-O", "coff", "-F", "pe-x86-64", "-i", input.Name(), "-o", *output)
	cmd.Stderr = os.Stderr
	return cmd.Run()
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
