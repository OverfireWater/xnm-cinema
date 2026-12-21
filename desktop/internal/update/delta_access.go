package update

// DeltaSize reports the signed patch size that upgrades current to this
// candidate. Zero means this release publishes no matching patch.
func (c *Candidate) DeltaSize(current string) int64 {
	if c == nil || current == "" {
		return 0
	}
	entries, err := c.materials.deltas(c.platform)
	if err != nil {
		return 0
	}
	for _, d := range entries {
		if d.From == current {
			return d.Size
		}
	}
	return 0
}

// HasDelta reports whether an incremental path exists for current.
func (c *Candidate) HasDelta(current string) bool { return c.DeltaSize(current) > 0 }

// DeltaThreshold is the largest patch-to-package ratio that still counts as a
// saving. Below 90% the extra apply step is clearly cheaper than the transfer;
// above it a near-full patch only adds risk and work.
const DeltaThreshold = 0.9

// WorthDelta reports whether the patch is meaningfully smaller than the full
// installer. A release whose archives share almost no bytes would otherwise
// make the client download the same number of bytes twice.
func (c *Candidate) WorthDelta(current string) bool {
	size := c.DeltaSize(current)
	return size > 0 && c.Size > 0 && float64(size) <= DeltaThreshold*float64(c.Size)
}
