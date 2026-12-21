package delta

import "bytes"

// Fixed-block rolling hash parameters. Blocks are indexed at a fixed stride;
// a match found at any block is greedily extended in both directions.
const (
	blockSize = 32
	stride    = 16
	hashBase  = uint32(16777619) // odd polynomial base, arithmetic wraps mod 2^32
	maxProbes = 8                // verified candidates checked per lookup
)

// blockPow returns hashBase^(blockSize-1) mod 2^32, used for rolling.
func blockPow() uint32 {
	p := uint32(1)
	for i := 0; i < blockSize-1; i++ {
		p *= hashBase
	}
	return p
}

func hashAt(data []byte, pos int) uint32 {
	h := uint32(0)
	for _, b := range data[pos : pos+blockSize] {
		h = h*hashBase + uint32(b)
	}
	return h
}

type index struct {
	base []byte
	hash []uint32
	pos  []uint32
}

const emptySlot = ^uint32(0)

// buildIndex indexes every stride-th block of base. It returns nil when base is
// too short to contain a full block.
func buildIndex(base []byte) *index {
	if len(base) < blockSize {
		return nil
	}
	blocks := (len(base)-blockSize)/stride + 1
	slots := 1
	for slots < blocks*2 {
		slots <<= 1
	}
	ix := &index{base: base, hash: make([]uint32, slots), pos: make([]uint32, slots)}
	for i := range ix.pos {
		ix.pos[i] = emptySlot
	}
	mask := uint32(slots - 1)
	pow := blockPow()
	h := hashAt(base, 0)
	for off := 0; off+blockSize <= len(base); off++ {
		if off%stride == 0 {
			ix.add(h, uint32(off), mask)
		}
		if off+blockSize < len(base) {
			h = (h-uint32(base[off])*pow)*hashBase + uint32(base[off+blockSize])
		}
	}
	return ix
}

func (ix *index) add(h, pos, mask uint32) {
	i := (h * 2654435761) & mask
	for ix.pos[i] != emptySlot {
		i = (i + 1) & mask
	}
	ix.hash[i] = h
	ix.pos[i] = pos
}

// lookup finds the base position with the longest forward match for target at
// pos among indexed blocks sharing the rolling hash h. Candidates are verified
// byte by byte, so hash collisions never produce false matches.
func (ix *index) lookup(target []byte, pos int, h, mask uint32) (int, bool) {
	window := target[pos : pos+blockSize]
	bestLen, bestPos := 0, 0
	found := false
	probes := 0
	i := (h * 2654435761) & mask
	for ix.pos[i] != emptySlot {
		if ix.hash[i] == h && probes < maxProbes {
			basePos := int(ix.pos[i])
			if bytes.Equal(ix.base[basePos:basePos+blockSize], window) {
				probes++
				n := blockSize
				for pos+n < len(target) && basePos+n < len(ix.base) && target[pos+n] == ix.base[basePos+n] {
					n++
				}
				if !found || n > bestLen || (n == bestLen && basePos < bestPos) {
					bestLen, bestPos, found = n, basePos, true
				}
			}
		}
		i = (i + 1) & mask
	}
	return bestPos, found
}
