package desktopupdate

import (
	"errors"
	"golang.org/x/sys/windows"
)

func space(path string, need int64) error {
	ptr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	var free uint64
	if err = windows.GetDiskFreeSpaceEx(ptr, &free, nil, nil); err != nil {
		return err
	}
	if free < uint64(need) {
		return errors.New("更新缓存磁盘空间不足")
	}
	return nil
}
