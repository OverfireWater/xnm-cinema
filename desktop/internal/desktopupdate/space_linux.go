package desktopupdate

import (
	"errors"
	"syscall"
)

func space(path string, need int64) error {
	var st syscall.Statfs_t
	if err := syscall.Statfs(path, &st); err != nil {
		return err
	}
	if st.Bavail*uint64(st.Bsize) < uint64(need) {
		return errors.New("更新缓存磁盘空间不足")
	}
	return nil
}
