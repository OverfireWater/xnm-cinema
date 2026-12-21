//go:build windows

package main

import (
	"embed"
	"fmt"
	webview "github.com/jchv/go-webview2"
	"golang.org/x/sys/windows"
	"io/fs"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"time"
	"xnm/desktop/internal/desktopupdate"
	"xnm/desktop/internal/winupdate"
)

//go:embed www
var assets embed.FS

var version string

func showError(err error) {
	text, _ := windows.UTF16PtrFromString(err.Error())
	title, _ := windows.UTF16PtrFromString("青橘放映室")
	windows.MessageBox(0, text, title, windows.MB_ICONERROR)
}
func main() {
	if recovering, err := winupdate.Recover(); err != nil {
		showError(err)
		return
	} else if recovering {
		return
	}
	root, err := fs.Sub(assets, "www")
	if err != nil {
		panic(err)
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:38157")
	if err != nil {
		// A random port would silently select another WebView storage origin.
		showError(fmt.Errorf("青橘已在运行或本机端口 38157 被占用，请退出原窗口后重试"))
		return
	}
	defer ln.Close()
	files := http.FileServer(http.FS(root))
	remote, err := url.Parse("https://xnm.gzykzy.top")
	if err != nil {
		panic(err)
	}
	proxy := &httputil.ReverseProxy{Rewrite: func(req *httputil.ProxyRequest) {
		req.SetURL(remote)
		req.Out.Header.Del("Cookie")
	}}
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, e error) {
		http.Error(w, "接口转发失败: "+e.Error(), 502)
	}
	host := ln.Addr().String()
	server := http.Server{ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 45 * time.Second, IdleTimeout: 60 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			http.Error(w, "Invalid host", 403)
			return
		}
		w.Header().Set("X-Frame-Options", "DENY")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			proxy.ServeHTTP(w, r)
			return
		}
		if r.URL.Path == "/" || r.URL.Path == "/index.html" {
			w.Header().Set("Cache-Control", "no-store")
		}
		files.ServeHTTP(w, r)
	})}
	win := webview.New(false)
	if win == nil {
		panic("Microsoft Edge WebView2 Runtime required")
	}
	defer win.Destroy()
	win.SetTitle("青橘放映室")
	win.SetSize(1280, 820, webview.HintNone)
	origin := "http://" + host
	updates, err := desktopupdate.New(desktopupdate.Host{
		Platform: "windows", Version: version, Ready: winupdate.Ready, Result: winupdate.Status,
		Launch: func(dir, _ string) error { return winupdate.Launch(dir) },
		Quit:   func() { win.Dispatch(func() { postMessage.Call(uintptr(win.Window()), 0x0010, 0, 0) }) },
	})
	if err != nil {
		showError(err)
		return
	}
	handler, script := updates.Bridge(host, server.Handler)
	server.Handler = handler
	go server.Serve(ln)
	defer server.Close()
	win.Init(script)
	configureCaption(win, origin)
	win.Navigate(origin + "/")
	win.Run()
}
