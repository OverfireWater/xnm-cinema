package desktopupdate

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

// The bootstrap travels only on the host's private pipe / WebView init script.
// A regular browser visiting the loopback site does not obtain this capability.
func (c *Controller) Bridge(host string, fallback http.Handler) (http.Handler, string) {
	var nonce [32]byte
	rand.Read(nonce[:])
	key := hex.EncodeToString(nonce[:])
	origin := "http://" + host
	const path = "/__qingju/update"
	js := fmt.Sprintf(`if(self===top && location.origin===%q && location.pathname==='/'){
 Object.defineProperty(window,'qingjuUpdate',{value:async function(action){
 const r=await fetch(%q,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',headers:{'X-QingJu':%q},body:action});
 if(!r.ok) throw new Error('桌面更新请求未完成，请重试');return r.json();}});
 }`, origin, path, key)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != path {
			fallback.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		if r.Host != host || r.Header.Get("Origin") != origin || r.Method != "POST" || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-QingJu")), []byte(key)) != 1 {
			http.Error(w, "Forbidden", 403)
			return
		}
		action, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 16))
		if err != nil {
			http.Error(w, "Invalid action", 400)
			return
		}
		status, err := c.Action(string(action))
		if err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(status)
	}), js
}
