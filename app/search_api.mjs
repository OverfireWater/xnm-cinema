// 小柠檬原版搜索接口的本地 HTTP 代理：把 /api/search、/api/detail 转给 Python 客户端。
// 起法：node app/search_api.mjs   （需要 tools/venv 装的 pycryptodome）
import http from "node:http";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const py = path.join(root, "tools/venv/bin/python");
const script = path.join(root, "tools/xnm_cli.py");

function runPy(args, timeout = 45000) {
  return new Promise((resolve, reject) => {
    execFile(py, [script, ...args], { cwd: root, timeout, maxBuffer: 1 << 26 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error("bad json: " + stdout.slice(0, 200)));
      }
    });
  });
}

const resolveCache = new Map();
const norm = (s) => String(s || "").normalize("NFKC").toLowerCase();
const STREAM_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

function remoteUrl(raw) {
  const s = String(raw || "");
  if (!/^https?:\/\//i.test(s)) throw new Error("bad upstream url");
  return s;
}

function isHlsUrl(url) {
  return /\.m3u8(?:$|[?&#])/i.test(url) || /getM3u8/i.test(url);
}

function proxifyUrl(raw, base) {
  const abs = new URL(raw, base).toString();
  if (/^(data:|skd:)/i.test(abs)) return abs;
  return (isHlsUrl(abs) ? "/api/stream.m3u8?url=" : "/api/segment?url=") + encodeURIComponent(abs);
}

function rewritePlaylist(text, base) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (m, uri) => {
          if (/^(data:|skd:)/i.test(uri)) return m;
          return 'URI="' + proxifyUrl(uri, base) + '"';
        });
      }
      return proxifyUrl(t, base);
    })
    .join("\n");
}

const XNM_HOST = "http://b6cd3b470.xnm102.com:12345/nxnm.php/v7/logs";
const XNM_HEADERS = {
  "user-agent": "Dart/3.13 (dart:io)",
  version: "2.2.1",
  "accept-encoding": "gzip",
  "version-number": "121",
  "content-type": "text/plain",
  "pk-id": "com.jinrisyxj.measure.xnme",
  "build-time": "1792425247488",
  platform: "android",
  "platform-version": "sdk_gphone_x86_64-userdebug 11 RSR1.210722.013.A2 10067904 dev-keys",
};

function upstreamFetch(url, range) {
  const headers = {
    "user-agent": STREAM_UA,
    accept: "*/*",
    "accept-encoding": "identity",
    referer: "https://www.baidu.com/",
  };
  if (range) headers.range = range;
  return fetch(url, { headers, redirect: "follow" });
}
const toCard = (it) => ({
  id: "xnm:" + it.vod_id,
  vodId: it.vod_id,
  title: it.vod_name || "",
  en: it.vod_en || "",
  genre: it.vod_remarks || "影视",
  year: it.vod_year || "",
  area: it.vod_area || "",
  lang: it.vod_lang || "",
  actor: it.vod_actor || "",
  remarks: it.vod_remarks || "",
  art: it.vod_pic || "",
  provider: "小柠檬",
  xnm: true,
  episodes: [],
});

http
  .createServer(async (req, res) => {
    const u = new URL(req.url, "http://localhost");
    const send = (code, obj) => {
      res.writeHead(code, {
        "content-type": "application/json; charset=utf-8",
        "access-control-allow-origin": "*",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(obj));
    };
    try {
      if (u.pathname === "/api/search") {
        const q = norm(u.searchParams.get("q") || "").trim();
        if (!q) return send(200, { items: [], total: 0 });
        const r = await runPy(["search", q]);
        const items = (r.data || []).map(toCard);
        return send(200, { items, total: r.total || items.length });
      }
      if (u.pathname === "/api/list") {
        const tid = u.searchParams.get("tid") || "21";
        const pg = u.searchParams.get("pg") || "1";
        const r = await runPy(["list", tid, pg]);
        return send(200, { items: (r.data || []).map(toCard), total: r.total || 0 });
      }
      if (u.pathname === "/api/detail") {
        const id = u.searchParams.get("id");
        if (!id) return send(400, { error: "id required" });
        const r = await runPy(["detail", id]);
        const vi = r.vod_info || {};
        const lines = {};
        for (const line of vi.vod_url_with_player || []) {
          const eps = [];
          for (const seg of (line.url || "").split("#")) {
            const i = seg.indexOf("$");
            if (i > 0) eps.push({ name: seg.slice(0, i).trim(), url: seg.slice(i + 1).trim() });
          }
          lines[line.name || line.code] = {
            code: line.code,
            secret: !!line.parse_secret,
            parseApi: line.parse_api || "",
            episodes: eps,
          };
        }
        return send(200, {
          id: Number(id),
          title: vi.vod_name || "",
          year: vi.vod_year || "",
          area: vi.vod_area || "",
          lang: vi.vod_lang || "",
          actor: vi.vod_actor || "",
          remarks: vi.vod_remarks || "",
          art: vi.vod_pic || "",
          content: vi.vod_content || "",
          lines,
        });
      }
      if (u.pathname === "/api/resolve") {
        const token = u.searchParams.get("token") || "";
        const code = u.searchParams.get("code") || "";
        const api = u.searchParams.get("api") || "";
        const secret = u.searchParams.get("secret") !== "0";
        if (!token) return send(400, { error: "token required" });
        if (!/^https?:\/\//.test(token) && !api) return send(400, { error: "api required" });
        const key = [code, api, secret ? 1 : 0, token].join("|");
        const hit = resolveCache.get(key);
        if (hit && hit.exp > Date.now()) return send(200, { url: hit.url, cached: true });
        const r = await runPy(["resolve", code, token, api, secret ? "1" : "0"], 90000);
        if (!r || !r.url) return send(502, { error: r?.error || "解析失败" });
        const rawUrl = r.url;
        const publicUrl = isHlsUrl(rawUrl)
          ? "/api/stream.m3u8?url=" + encodeURIComponent(rawUrl)
          : rawUrl;
        resolveCache.set(key, { url: publicUrl, exp: Date.now() + 30000 });
        return send(200, { url: publicUrl, raw: rawUrl });
      }
      if (u.pathname === "/api/xnm/raw") {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = Buffer.concat(chunks).toString("latin1");
        const resp = await fetch(XNM_HOST, {
          method: "POST",
          headers: XNM_HEADERS,
          body,
          redirect: "follow",
        });
        const buf = Buffer.from(await resp.arrayBuffer());
        res.writeHead(resp.status, {
          "content-type": "text/plain; charset=latin1",
          "access-control-allow-origin": "*",
          "cache-control": "no-store",
        });
        return res.end(buf);
      }
      if (u.pathname === "/api/stream.m3u8") {
        try {
          const upstream = remoteUrl(u.searchParams.get("url"));
          const resp = await upstreamFetch(upstream);
          const text = await resp.text();
          if (!resp.ok) {
            res.writeHead(502, { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" });
            return res.end("upstream status " + resp.status + ": " + text.slice(0, 300));
          }
          if (!/#EXTM3U/.test(text)) {
            res.writeHead(502, { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" });
            return res.end("upstream not m3u8: " + text.slice(0, 200));
          }
          const out = rewritePlaylist(text, resp.url || upstream);
          res.writeHead(200, {
            "content-type": "application/vnd.apple.mpegurl; charset=utf-8",
            "access-control-allow-origin": "*",
            "cache-control": "no-store",
          });
          return res.end(out);
        } catch (e) {
          res.writeHead(502, { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" });
          return res.end("stream error: " + String(e.message || e));
        }
      }
      if (u.pathname === "/api/segment") {
        try {
          const upstream = remoteUrl(u.searchParams.get("url"));
          const resp = await upstreamFetch(upstream, req.headers.range);
          if (!resp.ok) {
            res.writeHead(502, { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" });
            return res.end("upstream status " + resp.status);
          }
          const buf = Buffer.from(await resp.arrayBuffer());
          const headers = {
            "access-control-allow-origin": "*",
            "cache-control": "no-store",
            "content-type": resp.headers.get("content-type") || "application/octet-stream",
            "content-length": String(buf.length),
            "accept-ranges": resp.headers.get("accept-ranges") || "bytes",
          };
          const cr = resp.headers.get("content-range");
          if (cr) headers["content-range"] = cr;
          res.writeHead(resp.status, headers);
          return res.end(buf);
        } catch (e) {
          res.writeHead(502, { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" });
          return res.end("segment error: " + String(e.message || e));
        }
      }
      send(404, { error: "not found" });
    } catch (e) {
      send(502, { error: String(e.message || e) });
    }
  })
  .listen(8901, "127.0.0.1", () => console.log("xnm search api on 8901"));
