package main

import (
	"fmt"
	"os"
	"strconv"

	"xnm/desktop/internal/winupdate"
)

func main() {
	if len(os.Args) != 3 {
		os.Exit(2)
	}
	parent, err := strconv.ParseUint(os.Args[2], 10, 32)
	if err != nil || parent == 0 {
		os.Exit(2)
	}
	if err = winupdate.Run(os.Args[1], uint32(parent)); err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
}
