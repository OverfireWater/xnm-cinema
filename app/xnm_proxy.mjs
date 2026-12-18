// 开发环境用的同源反向代理：只做原样透传，不做任何解密。
// 正式部署由 nginx 承担同样的职责（见 deploy/nginx/default.conf）。
import http from "node:http";
import { Readable } from "node:stream";

const PORT = Number(process.env.PORT || 8901);
const XNM_HOST = process.env.XNM_HOST || "b6cd3b470.xnm102.com";
const PARSE_HOST = process.env.XNM_PARSE_HOST || "b379b620a.appjx002.com";
const PARSE_BACKUP = (process.env.XNM_PARSE_BACKUP || "f2f1ae5.appjx001.com,178.98.33.194")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const JX_HOST = process.env.XNM_JX_HOST || "jx.alibabacloud.vip";

const STREAM_HOSTS = {
  svip: "https://svip.tyghyj.com",
  qq: "https://omts.tc.qq.com",
  ali: "http://log.alibabacloud.vip",
  yk: "http://1f.youku.icu",
  cdnlz: "https://v.cdnlz14.com",
  ffzy: "https://vip.ffzy-plays.com",
  nby: "http://43.248.96.62:9090",
};

const STREAM_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const XNM_HEADERS = {
  "user-agent": "Dart/3.13 (dart:io)",
  version: "2.2.1",
  "accept-encoding": "gzip",
  "version-number": "121",
  "content-type": "text/plain",
  "pk-id": "com.jinrisyxj.measure.xnme",
  "build-time": "1792425247488",
  platform: "android",
  "platform-version":
    "sdk_gphone_x86_64-userdebug 11 RSR1.210722.013.A2 10067904 dev-keys",
};

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
};

function openUrl(raw) {
  const s = String(raw || "");
  if (!/^https?:\/\//i.test(s)) throw new Error("bad upstream url");
  return s;
}

const isHlsUrl = (url) => /\.m3u8(?:$|[?&#])/i.test(url) || /getM3u8/i.test(url);

function proxify(raw, base) {
  const abs = new URL(raw, base).toString();
  if (/^(data:|skd:)/i.test(abs)) return abs;
  return (
    (isHlsUrl(abs) ? "/api/stream.m3u8?url=" : "/api/segment?url=") +
    encodeURIComponent(abs)
  );
}

function rewritePlaylist(text, base) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith("#"))
        return line.replace(/URI="([^"]+)"/g, (m, uri) =>
          /^(data:|skd:)/i.test(uri) ? m : 'URI="' + proxify(uri, base) + '"',
        );
      return proxify(t, base);
    })
    .join("\n");
}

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

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

async function tryHosts(hosts, path, init) {
  let last;
  for (const host of hosts) {
    try {
      return await fetch(`http://${host}:12345${path}`, init);
    } catch (e) {
      last = e;
    }
  }
  throw last || new Error("no upstream");
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  const send = (code, body, type = "application/json; charset=utf-8") => {
    res.writeHead(code, {
      "content-type": type,
      "cache-control": "no-store",
      ...CORS,
    });
    res.end(body);
  };

  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS);
    return res.end();
  }

  try {
    // 主接口：浏览器只送密文，头部由这里补齐
    if (u.pathname === "/api/xnm/raw" && req.method === "POST") {
      const body = await readBody(req);
      const resp = await fetch(`http://${XNM_HOST}:12345/nxnm.php/v7/logs`, {
        method: "POST",
        headers: XNM_HEADERS,
        body,
        redirect: "follow",
      });
      const buf = Buffer.from(await resp.arrayBuffer());
      return send(resp.status, buf, "text/plain; charset=latin1");
    }

    // 解析接口：/api/parse/{kind}?url=...&host=...
    if (u.pathname.startsWith("/api/parse/")) {
      const kind = u.pathname.slice("/api/parse/".length).replace(/[^a-z0-9_]/gi, "");
      if (!kind) return send(400, JSON.stringify({ error: "kind required" }));
      const target = u.searchParams.get("url") || "";
      const hosts = [u.searchParams.get("host") || PARSE_HOST, ...PARSE_BACKUP];
      const resp = await tryHosts(
        hosts,
        `/${kind}?url=${encodeURIComponent(target)}`,
        { headers: { "user-agent": "Dart/3.13 (dart:io)", "accept-encoding": "gzip" } },
      );
      const buf = Buffer.from(await resp.arrayBuffer());
      return send(resp.status, buf, "application/json; charset=utf-8");
    }

    // 独家线路解析：/api/jx?url=...
    if (u.pathname === "/api/jx") {
      const target = u.searchParams.get("url") || "";
      const resp = await fetch(
        `http://${JX_HOST}/jx?url=${encodeURIComponent(target)}`,
        { headers: { "user-agent": "Dart/3.13 (dart:io)", "accept-encoding": "gzip" } },
      );
      const buf = Buffer.from(await resp.arrayBuffer());
      return send(resp.status, buf, "application/json; charset=utf-8");
    }

    // 固定宿主的流媒体透传（浏览器侧负责 m3u8 重写）
    if (u.pathname.startsWith("/api/stream/")) {
      const seg = u.pathname.slice("/api/stream/".length).split("/")[0];
      const base = STREAM_HOSTS[seg];
      if (!base) return send(404, JSON.stringify({ error: "unknown stream host" }));
      const rest = u.pathname.slice("/api/stream/".length + seg.length);
      const resp = await upstreamFetch(base + rest + u.search, req.headers.range);
      if (!resp.ok) return send(502, `upstream ${resp.status}`, "text/plain; charset=utf-8");
      const buf = Buffer.from(await resp.arrayBuffer());
      const headers = {
        ...CORS,
        "cache-control": "no-store",
        "content-type": resp.headers.get("content-type") || "application/octet-stream",
        "content-length": String(buf.length),
        "accept-ranges": resp.headers.get("accept-ranges") || "bytes",
      };
      const cr = resp.headers.get("content-range");
      if (cr) headers["content-range"] = cr;
      res.writeHead(resp.status, headers);
      return res.end(buf);
    }

    // m3u8 原样代理，并把内嵌 URI 改写成同源地址
    if (u.pathname === "/api/img") {
      const target = u.searchParams.get("url") || "";
      let parsed;
      try {
        parsed = new URL(target);
      } catch {
        res.writeHead(400, { "content-type": "text/plain" });
        return res.end("bad image url");
      }
      if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) {
        res.writeHead(400, { "content-type": "text/plain" });
        return res.end("bad image url");
      }
      let upstream;
      try {
        upstream = await fetch(target, {
          headers: {
            "user-agent": STREAM_UA,
            accept: "image/avif,image/webp,image/*,*/*;q=0.8",
            referer: parsed.origin + "/",
          },
          redirect: "follow",
        });
      } catch (e) {
        res.writeHead(502, { "content-type": "text/plain" });
        return res.end("image fetch error: " + String(e.message || e));
      }
      if (!upstream.ok) {
        res.writeHead(502, { "content-type": "text/plain" });
        return res.end("image upstream " + upstream.status);
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      const type =
        buf[0] === 0x47 && buf[1] === 0x49
          ? "image/gif"
          : buf[0] === 0xff && buf[1] === 0xd8
            ? "image/jpeg"
            : buf[0] === 0x89 && buf[1] === 0x50
              ? "image/png"
              : String(upstream.headers.get("content-type") || "image/jpeg").startsWith("image/")
                ? upstream.headers.get("content-type")
                : "image/jpeg";
      res.writeHead(200, {
        "content-type": type,
        "content-length": String(buf.length),
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=86400",
      });
      res.end(buf);
      return;
    }
    if (u.pathname === "/api/stream.m3u8") {
      const upstream = openUrl(u.searchParams.get("url"));
      const resp = await upstreamFetch(upstream);
      const text = await resp.text();
      if (!resp.ok) return send(502, `upstream ${resp.status}: ${text.slice(0, 200)}`, "text/plain; charset=utf-8");
      if (!/#EXTM3U/.test(text)) return send(502, `upstream not m3u8: ${text.slice(0, 200)}`, "text/plain; charset=utf-8");
      const out = rewritePlaylist(text, resp.url || upstream);
      return send(200, out, "application/vnd.apple.mpegurl; charset=utf-8");
    }

    // 分段/密钥透传
    if (u.pathname === "/api/segment") {
      const upstream = openUrl(u.searchParams.get("url"));
      const resp = await upstreamFetch(upstream, req.headers.range);
      if (!resp.ok) return send(502, `upstream ${resp.status}`, "text/plain; charset=utf-8");
      const buf = Buffer.from(await resp.arrayBuffer());
      const headers = {
        ...CORS,
        "cache-control": "no-store",
        "content-type": resp.headers.get("content-type") || "application/octet-stream",
        "content-length": String(buf.length),
        "accept-ranges": resp.headers.get("accept-ranges") || "bytes",
      };
      const cr = resp.headers.get("content-range");
      if (cr) headers["content-range"] = cr;
      res.writeHead(resp.status, headers);
      return res.end(buf);
    }

    // 兼容旧接口：开发脚本仍在用
    if (u.pathname === "/api/health") return send(200, JSON.stringify({ ok: true }));

    send(404, JSON.stringify({ error: "not found" }));
  } catch (e) {
    if (!res.headersSent) send(502, JSON.stringify({ error: String(e.message || e) }));
    else res.end();
  }
});

server.listen(PORT, "127.0.0.1", () =>
  console.log(`xnm proxy on ${PORT} → ${XNM_HOST}`),
);
