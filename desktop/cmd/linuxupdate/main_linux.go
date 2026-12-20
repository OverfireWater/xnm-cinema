package main

import (
	"fmt"
	"os"

	"xnm/desktop/internal/linuxupdate"
)

func main() {
	if err := linuxupdate.Run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
