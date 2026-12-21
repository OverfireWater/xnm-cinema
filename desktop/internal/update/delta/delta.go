// Package delta implements the deterministic QJDP1 binary patch format used by
// QingJu desktop incremental updates. It is pure Go, has no third-party
// dependencies and behaves identically on Windows and Linux.
//
// Patch layout (all integers little endian):
//
//	"QJDP1"            5 bytes magic
//	format version     uint16  (currently 1)
//	flags              uint16  (must be 0)
//	target size        uint64
//	base SHA-256       32 bytes
//	target SHA-256     32 bytes
//	instruction stream:
//	    0x00            END (must appear exactly once, ends the instructions)
//	    0x01            COPY    offset uint64, length uint64
//	    0x02            LITERAL length uint64
//	literal stream:     one compress/flate stream holding all literal bytes
//
// LITERAL instructions consume consecutive bytes from the decompressed literal
// stream. COPY instructions copy a range of the base file. The application side
// verifies the target length and SHA-256 before any output becomes visible.
package delta

import (
	"bytes"
	"compress/flate"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

const (
	// Magic identifies a QJDP1 patch.
	Magic = "QJDP1"
	// Format is the current patch format version.
	Format = 1
	// HeaderSize is the fixed header length in bytes.
	HeaderSize = 5 + 2 + 2 + 8 + 32 + 32
	// MaxTargetSize bounds reconstructed files and base files.
	MaxTargetSize = 4 << 30
	// MaxPatchSize bounds patch files so a malformed header cannot exhaust memory.
	MaxPatchSize = 1 << 30

	opEnd     = 0x00
	opCopy    = 0x01
	opLiteral = 0x02
)

// Header is the fixed-size metadata at the start of every QJDP1 patch.
type Header struct {
	Format       uint16
	Flags        uint16
	TargetSize   uint64
	BaseSHA256   [sha256.Size]byte
	TargetSHA256 [sha256.Size]byte
}

// Inspect validates and decodes the patch header. It does not validate the
// instruction stream; use Apply or ApplyFile for that.
func Inspect(patch []byte) (Header, error) {
	var h Header
	if len(patch) < HeaderSize {
		return h, errors.New("增量补丁头部被截断")
	}
	if string(patch[:5]) != Magic {
		return h, errors.New("增量补丁标识错误")
	}
	h.Format = binary.LittleEndian.Uint16(patch[5:7])
	h.Flags = binary.LittleEndian.Uint16(patch[7:9])
	h.TargetSize = binary.LittleEndian.Uint64(patch[9:17])
	copy(h.BaseSHA256[:], patch[17:49])
	copy(h.TargetSHA256[:], patch[49:81])
	if h.Format != Format {
		return h, fmt.Errorf("不支持的增量补丁格式版本 %d", h.Format)
	}
	if h.Flags != 0 {
		return h, errors.New("增量补丁标志位无效")
	}
	if h.TargetSize > MaxTargetSize {
		return h, errors.New("增量补丁目标大小超出上限")
	}
	return h, nil
}

func encodeHeader(h Header) []byte {
	out := make([]byte, HeaderSize)
	copy(out[:5], Magic)
	binary.LittleEndian.PutUint16(out[5:7], h.Format)
	binary.LittleEndian.PutUint16(out[7:9], h.Flags)
	binary.LittleEndian.PutUint64(out[9:17], h.TargetSize)
	copy(out[17:49], h.BaseSHA256[:])
	copy(out[49:81], h.TargetSHA256[:])
	return out
}

// Generate creates a deterministic QJDP1 patch that transforms base into target.
// Identical inputs always produce identical bytes.
func Generate(base, target []byte) ([]byte, error) {
	if len(base) > MaxTargetSize || len(target) > MaxTargetSize {
		return nil, errors.New("文件超过增量补丁大小上限")
	}
	hdr := Header{
		Format:       Format,
		TargetSize:   uint64(len(target)),
		BaseSHA256:   sha256.Sum256(base),
		TargetSHA256: sha256.Sum256(target),
	}
	var ins bytes.Buffer
	var literals [][]byte
	literalTotal := 0
	addLiteral := func(seg []byte) {
		if len(seg) == 0 {
			return
		}
		literals = append(literals, seg)
		literalTotal += len(seg)
		writeOp(&ins, opLiteral, uint64(len(seg)))
	}

	ix := buildIndex(base)
	last := 0 // next target byte not yet emitted
	pos := 0  // current scan position in target
	if ix != nil && len(target) >= blockSize {
		mask := uint32(len(ix.pos) - 1)
		pow := blockPow()
		h := hashAt(target, 0)
		for pos+blockSize <= len(target) {
			if best, ok := ix.lookup(target, pos, h, mask); ok {
				startT, startB := pos, best
				for startT > last && startB > 0 && target[startT-1] == base[startB-1] {
					startT--
					startB--
				}
				endT, endB := pos+blockSize, best+blockSize
				for endT < len(target) && endB < len(base) && target[endT] == base[endB] {
					endT++
					endB++
				}
				if startT > last {
					addLiteral(target[last:startT])
				}
				writeCopy(&ins, uint64(startB), uint64(endT-startT))
				last = endT
				pos = endT
				if pos+blockSize <= len(target) {
					h = hashAt(target, pos)
				}
				continue
			}
			if pos+blockSize < len(target) {
				h = (h-uint32(target[pos])*pow)*hashBase + uint32(target[pos+blockSize])
			}
			pos++
		}
	}
	if last < len(target) {
		addLiteral(target[last:])
	}

	// Literal segments are slices of target, so no second copy of the literal
	// data is kept in memory. The compressed stream is appended directly to the
	// final patch buffer.
	capacity := HeaderSize + ins.Len() + 1 + literalTotal + literalTotal/1024 + 64
	if capacity > MaxPatchSize+1024 {
		capacity = MaxPatchSize + 1024
	}
	out := make([]byte, 0, capacity)
	out = append(out, encodeHeader(hdr)...)
	out = append(out, ins.Bytes()...)
	out = append(out, opEnd)
	fw, err := flate.NewWriter(appender{buf: &out}, flate.DefaultCompression)
	if err != nil {
		return nil, err
	}
	for _, seg := range literals {
		if _, err = fw.Write(seg); err != nil {
			return nil, err
		}
	}
	if err = fw.Close(); err != nil {
		return nil, err
	}
	if len(out) > MaxPatchSize {
		return nil, errors.New("生成的增量补丁超过大小上限")
	}
	return out, nil
}

type appender struct{ buf *[]byte }

func (a appender) Write(p []byte) (int, error) {
	*a.buf = append(*a.buf, p...)
	return len(p), nil
}

func writeOp(buf *bytes.Buffer, op byte, n uint64) {
	buf.WriteByte(op)
	var tmp [8]byte
	binary.LittleEndian.PutUint64(tmp[:], n)
	buf.Write(tmp[:])
}

func writeCopy(buf *bytes.Buffer, offset, length uint64) {
	buf.WriteByte(opCopy)
	var tmp [16]byte
	binary.LittleEndian.PutUint64(tmp[:8], offset)
	binary.LittleEndian.PutUint64(tmp[8:], length)
	buf.Write(tmp[:])
}

// Apply reconstructs the target bytes from base and patch. It verifies the base
// hash, every instruction bound, the target size and the target SHA-256; any
// mismatch returns an error instead of partial output.
func Apply(base, patch []byte) ([]byte, error) {
	var out bytes.Buffer
	if err := apply(base, patch, &out); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

type instruction struct {
	op          byte
	offset, len uint64
}

func apply(base, patch []byte, w io.Writer) error {
	hdr, err := Inspect(patch)
	if err != nil {
		return err
	}
	if uint64(len(base)) > MaxTargetSize {
		return errors.New("基线文件超过增量补丁大小上限")
	}
	if sha256.Sum256(base) != hdr.BaseSHA256 {
		return errors.New("基线文件与增量补丁不匹配")
	}
	body := patch[HeaderSize:]

	// First pass: decode and bound-check every instruction up to END. The
	// compressed literal stream starts right after END, so instructions are
	// replayed only once that offset is known.
	var ops []instruction
	pos := 0
	litStart := -1
	planned := uint64(0)
	for {
		if pos >= len(body) {
			return errors.New("增量补丁指令流被截断")
		}
		op := body[pos]
		pos++
		switch op {
		case opEnd:
			litStart = pos
		case opCopy:
			if len(body)-pos < 16 {
				return errors.New("增量补丁拷贝指令被截断")
			}
			offset := binary.LittleEndian.Uint64(body[pos : pos+8])
			length := binary.LittleEndian.Uint64(body[pos+8 : pos+16])
			pos += 16
			if length == 0 || offset > uint64(len(base)) || length > uint64(len(base))-offset {
				return errors.New("增量补丁拷贝指令越界")
			}
			if length > hdr.TargetSize-planned {
				return errors.New("增量补丁输出超过目标大小")
			}
			ops = append(ops, instruction{op: opCopy, offset: offset, len: length})
			planned += length
		case opLiteral:
			if len(body)-pos < 8 {
				return errors.New("增量补丁字面量指令被截断")
			}
			length := binary.LittleEndian.Uint64(body[pos : pos+8])
			pos += 8
			if length == 0 || length > hdr.TargetSize-planned {
				return errors.New("增量补丁字面量长度越界")
			}
			ops = append(ops, instruction{op: opLiteral, len: length})
			planned += length
		default:
			return fmt.Errorf("增量补丁包含未知指令 0x%02x", op)
		}
		if litStart >= 0 {
			break
		}
	}
	if planned != hdr.TargetSize {
		return errors.New("增量补丁重建长度与目标不符")
	}

	// Second pass: replay instructions against the base and the literal stream.
	sum := sha256.New()
	var dst io.Writer = sum
	if w != nil {
		dst = io.MultiWriter(w, sum)
	}
	br := bytes.NewReader(body[litStart:])
	fr := flate.NewReader(br)
	defer fr.Close()
	buf := make([]byte, 128<<10)
	for _, ins := range ops {
		if ins.op == opCopy {
			if _, err := dst.Write(base[ins.offset : ins.offset+ins.len]); err != nil {
				return err
			}
			continue
		}
		if err := copyExact(dst, fr, ins.len, buf); err != nil {
			return err
		}
	}
	// The decompressed literal stream must end exactly where the instructions
	// stop consuming it, and no trailing bytes may follow the flate stream.
	var extra [1]byte
	for {
		n, readErr := fr.Read(extra[:])
		if n > 0 {
			return errors.New("增量补丁包含多余的字面量数据")
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return fmt.Errorf("增量补丁字面量流损坏: %w", readErr)
		}
	}
	if err := fr.Close(); err != nil {
		return fmt.Errorf("增量补丁字面量流损坏: %w", err)
	}
	if br.Len() != 0 {
		return errors.New("增量补丁末尾存在多余数据")
	}
	if !bytes.Equal(sum.Sum(nil), hdr.TargetSHA256[:]) {
		return errors.New("增量补丁重建结果 SHA-256 校验失败")
	}
	return nil
}

func copyExact(dst io.Writer, src io.Reader, n uint64, buf []byte) error {
	for n > 0 {
		want := len(buf)
		if uint64(want) > n {
			want = int(n)
		}
		got, err := src.Read(buf[:want])
		if got > 0 {
			if _, werr := dst.Write(buf[:got]); werr != nil {
				return werr
			}
			n -= uint64(got)
			if n == 0 {
				return nil
			}
		}
		if err != nil {
			if err == io.EOF {
				return errors.New("增量补丁字面量流提前结束")
			}
			return fmt.Errorf("增量补丁字面量流损坏: %w", err)
		}
		if got == 0 {
			return errors.New("增量补丁字面量流提前结束")
		}
	}
	return nil
}

// GenerateFile reads basePath and targetPath and writes the patch to outPath.
// The output file is replaced atomically only after generation succeeds.
func GenerateFile(basePath, targetPath, outPath string) error {
	base, err := readRegular(basePath, MaxTargetSize)
	if err != nil {
		return err
	}
	target, err := readRegular(targetPath, MaxTargetSize)
	if err != nil {
		return err
	}
	patch, err := Generate(base, target)
	if err != nil {
		return err
	}
	return writeAtomic(outPath, patch)
}

// ApplyFile reconstructs the target from basePath and patchPath into outPath.
// It writes to a temporary file in the destination directory, verifies the
// target SHA-256 and length, and only then renames it into place. On any error
// outPath is left untouched and the temporary file is removed.
func ApplyFile(basePath, patchPath, outPath string) error {
	base, err := readRegular(basePath, MaxTargetSize)
	if err != nil {
		return err
	}
	patch, err := readRegular(patchPath, MaxPatchSize)
	if err != nil {
		return err
	}
	dir := filepath.Dir(outPath)
	tmp, err := os.CreateTemp(dir, ".qjpatch-apply-*")
	if err != nil {
		return err
	}
	name := tmp.Name()
	closed := false
	remove := true
	defer func() {
		if !closed {
			tmp.Close()
		}
		if remove {
			os.Remove(name)
		}
	}()
	if err := apply(base, patch, tmp); err != nil {
		return err
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	closed = true
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(name, outPath); err != nil {
		return err
	}
	remove = false
	return nil
}

func readRegular(path string, limit int64) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() < 0 || info.Size() > limit {
		return nil, fmt.Errorf("文件类型或大小无效 %s", filepath.Base(path))
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	actual, err := f.Stat()
	if err != nil || !os.SameFile(info, actual) {
		return nil, fmt.Errorf("读取时文件已更换 %s", filepath.Base(path))
	}
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("文件超过大小上限 %s", filepath.Base(path))
	}
	return data, nil
}

func writeAtomic(outPath string, data []byte) error {
	dir := filepath.Dir(outPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".qjpatch-gen-*")
	if err != nil {
		return err
	}
	name := tmp.Name()
	closed := false
	remove := true
	defer func() {
		if !closed {
			tmp.Close()
		}
		if remove {
			os.Remove(name)
		}
	}()
	if _, err := tmp.Write(data); err != nil {
		return err
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	closed = true
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(name, outPath); err != nil {
		return err
	}
	remove = false
	return nil
}
