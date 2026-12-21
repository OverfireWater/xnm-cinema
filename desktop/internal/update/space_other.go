//go:build !linux && !windows

package update

func freeSpace(string) (uint64, error) { return ^uint64(0), nil }
