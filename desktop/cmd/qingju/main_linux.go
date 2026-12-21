// Linux desktop sidecar. The GTK process owns the stdin pipe and the window.
package main

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"xnm/desktop/internal/desktopupdate"
	"xnm/desktop/internal/linuxupdate"
)

var version string

const address = "127.0.0.1:38157"
const origin = "http://" + address

// These optional catalog assets are omitted only from the Linux package.
var optional = regexp.MustCompile(`^/(media/(sintel|bunny)\.mp4|posters/(film|tv)[a-f0-9]+\.webp)$`)

func handler(www string, remote *url.URL) http.Handler {
	files := http.FileServer(http.Dir(www))
	proxy := &httputil.ReverseProxy{
		Rewrite: func(req *httputil.ProxyRequest) {
			req.SetURL(remote)
			req.Out.Header.Del("Cookie")
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			http.Error(w, "网络连接失败，请检查网络后重试", http.StatusBadGateway)
		},
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != address || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != origin) {
			http.Error(w, "Invalid origin", http.StatusForbidden)
			return
		}
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			proxy.ServeHTTP(w, r)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		if optional.MatchString(r.URL.Path) {
			proxy.ServeHTTP(w, r)
			return
		}
		// Reproducible packages can have identical modification times across builds.
		// Always send the current HTML, which references this build's hashed chunks.
		if r.URL.Path == "/" || r.URL.Path == "/index.html" {
			w.Header().Set("Cache-Control", "no-store")
			r.Header.Del("If-Modified-Since")
		}
		if r.URL.Path != "/" && strings.HasSuffix(r.URL.Path, "/") {
			http.NotFound(w, r)
			return
		}
		files.ServeHTTP(w, r)
	})
}

func run() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	www := filepath.Join(filepath.Dir(exe), "../../share/qingju/www")
	if _, err = os.Stat(filepath.Join(www, "index.html")); err != nil {
		return err
	}
	remote, err := url.Parse("https://xnm.gzykzy.top")
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		fmt.Println("PORT_BUSY")
		return err
	}
	updates, err := desktopupdate.New(desktopupdate.Host{Platform: "linux", Version: version, Ready: linuxupdate.Ready, Result: linuxupdate.Status, Launch: linuxupdate.Launch, Quit: func() { fmt.Println("QUIT_FOR_UPDATE") }})
	if err != nil {
		return err
	}
	routes, script := updates.Bridge(address, handler(www, remote))
	server := &http.Server{Handler: routes, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 45 * time.Second, IdleTimeout: 60 * time.Second}
	ended := make(chan error, 1)
	go func() { ended <- server.Serve(listener) }()
	closed := make(chan struct{})
	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		close(closed)
	}()
	fmt.Println(origin)
	fmt.Println(base64.StdEncoding.EncodeToString([]byte(script)))
	select {
	case <-closed:
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		if server.Shutdown(ctx) != nil {
			return server.Close()
		}
		return nil
	case err = <-ended:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	}
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
