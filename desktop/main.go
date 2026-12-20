package main

import (
	"embed"
	webview "github.com/jchv/go-webview2"
	"io/fs"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"time"
)

//go:embed www
var assets embed.FS

func main() {
	root, err := fs.Sub(assets, "www")
	if err != nil {
		panic(err)
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:38157")
	if err != nil {
		ln, err = net.Listen("tcp4", "127.0.0.1:0")
		if err != nil {
			panic(err)
		}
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
	server := http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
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
	go server.Serve(ln)
	defer server.Close()
	win := webview.New(false)
	if win == nil {
		panic("Microsoft Edge WebView2 Runtime required")
	}
	defer win.Destroy()
	win.SetTitle("青橘放映室")
	win.SetSize(1280, 820, webview.HintNone)
	origin := "http://" + host
	configureCaption(win, origin)
	win.Navigate(origin + "/")
	win.Run()
}
