package main

// coff is the fallback for hosts without MinGW binutils. It emits a single
// read-only .rsrc section. Resource identifiers are sorted by resources().
func coff(items []resource) []byte {
	type group struct {
		kind  uint16
		count int
	}
	var groups []group
	for _, it := range items {
		if len(groups) == 0 || groups[len(groups)-1].kind != it.kind {
			groups = append(groups, group{kind: it.kind})
		}
		groups[len(groups)-1].count++
	}
	var section, relocs, payload buffer
	directory := func(n int) { section.dword(0, 0, 0); section.word(0, uint16(n)) }
	child := func(id uint16, offset int) { section.dword(uint32(id), 0x80000000|uint32(offset)) }
	// Three levels of IMAGE_RESOURCE_DIRECTORY: type, ID, language.
	directory(len(groups))
	pos := 16 + 8*len(groups)
	for _, g := range groups {
		child(g.kind, pos)
		pos += 16 + 8*g.count
	}
	index := 0
	for _, g := range groups {
		directory(g.count)
		for range g.count {
			child(items[index].id, pos)
			index++
			pos += 24
		}
	}
	for range items {
		directory(1)
		section.dword(lang, uint32(pos))
		pos += 16
	}
	for _, it := range items {
		// IMAGE_RESOURCE_DATA_ENTRY.OffsetToData is an RVA, patched by the Go linker.
		relocs.dword(uint32(section.Len()), 0)
		relocs.word(3) // IMAGE_REL_AMD64_ADDR32NB
		section.dword(uint32(pos+payload.Len()), uint32(len(it.data)), 0, 0)
		payload.Write(it.data)
		payload.align()
	}
	section.Write(payload.Bytes())
	var file buffer
	const start = 20 + 40 // IMAGE_FILE_HEADER + IMAGE_SECTION_HEADER
	relocOffset := uint32(start + section.Len())
	file.word(0x8664, 1)
	file.dword(0, relocOffset+uint32(relocs.Len()), 1)
	file.word(0, 0)
	const symbol = ".rsrc\x00\x00\x00"
	file.WriteString(symbol)
	file.dword(0, 0, uint32(section.Len()), start, relocOffset, 0)
	file.word(uint16(len(items)), 0)
	file.dword(0x40300040)
	file.Write(section.Bytes())
	file.Write(relocs.Bytes())
	file.WriteString(symbol)
	file.dword(0)
	file.word(1, 0)
	file.Write([]byte{3, 0}) // static section symbol
	file.dword(4)            // empty COFF string table
	return file.Bytes()
}
