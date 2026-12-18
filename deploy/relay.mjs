// 透明传输层：只负责把主接口/解析接口请求转到可达的备用节点。
// 不做任何加解密；加解密全部在浏览器 React 代码里完成。
// 之所以需要它：生产服务器到主接口机房 IP 的直连被阻断，而备用节点可达且 DNS 会轮换。
import http from "node:http";
import dns from "node:dns/promises";
import { Readable } from "node:stream";

const PORT = Number(process.env.XNM_RELAY_PORT || 8901);
const MAIN_HOST = "b6cd3b470.xnm102.com:12345";
const PARSE_HOST = "b379b620a.appjx002.com:12345";

const MAIN_UPSTREAMS = (process.env.XNM_MAIN_UPSTREAMS || "f2f1ae5.appjx001.com")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const PARSE_UPSTREAMS = (
  process.env.XNM_PARSE_UPSTREAMS || "f2f1ae5.appjx001.com,178.98.33.194"
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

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
  "version-number": "121",
  "pk-id": "com.jinrisyxj.measure.xnme",
  "build-time": "1792425247488",
  platform: "android",
  "platform-version":
    "sdk_gphone_x86_64-userdebug 11 RSR1.210722.013.A2 10067904 dev-keys",
  "content-type": "text/plain",
  "accept-encoding": "gzip",
};

const ipCache = new Map();
const goodIp = new Map();

async function ipsOf(value) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(value)) return [value];
  const hit = ipCache.get(value);
  if (hit && Date.now() - hit.at < 60000) return hit.ips;
  let ips = [];
  try {
    ips = await dns.resolve4(value);
  } catch {
    ips = [];
  }
  ipCache.set(value, { ips, at: Date.now() });
  return ips;
}

async function candidates(upstreams, pool) {
  const all = [];
  for (const host of upstreams) for (const ip of await ipsOf(host)) all.push(ip);
  const good = goodIp.get(pool);
  if (good && all.includes(good)) all.splice(all.indexOf(good), 1), all.unshift(good);
  return [...new Set(all)];
}

function once(ip, port, path, method, body, headers, timeout = 2800) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: ip,
        port,
        path,
        method,
        headers: { ...headers, "content-length": body ? body.length : 0 },
        timeout,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), ip }),
        );
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (body && body.length) req.write(body);
    req.end();
  });
}

async function onceChecked(ip, port, path, method, body, headers, timeout) {
  const r = await once(ip, port, path, method, body, headers, timeout);
  if (r.status >= 500) throw new Error(`upstream ${r.status}`);
  return r;
}

async function raceIps(ips, port, path, method, body, headers, batchSize, timeout) {
  let last;
  for (let i = 0; i < ips.length; i += batchSize) {
    const batch = ips.slice(i, i + batchSize);
    try {
      return await Promise.any(
        batch.map((ip) => onceChecked(ip, port, path, method, body, headers, timeout)),
      );
    } catch (e) {
      last = e;
    }
  }
  throw last || new Error("all upstreams failed");
}

async function relay(pool, upstreams, hostHeader, path, method, body) {
  const ips = await candidates(upstreams, pool);
  if (!ips.length) throw new Error(`no upstream ip for ${pool}`);
  const port = pool === "jx" ? 80 : 12345;
  const headers = {
    host: hostHeader,
    ...(pool === "main"
      ? XNM_HEADERS
      : { "user-agent": "Dart/3.13 (dart:io)", "accept-encoding": "gzip" }),
  };
  const list = ips.slice(0, 30);
  // 先试上次成功的 IP，失败后再按小批量并发探测其余 IP
  if (goodIp.get(pool)) {
    try {
      const r = await onceChecked(goodIp.get(pool), port, path, method, body, headers, 2600);
      return r;
    } catch {
      list.splice(list.indexOf(goodIp.get(pool)), 1);
    }
  }
  const r = await raceIps(list, port, path, method, body, headers, 4, 4000);
  if (r.ip) goodIp.set(pool, r.ip);
  return r;
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  const send = (status, headers, body) => {
    res.writeHead(status, {
      "content-type": headers["content-type"] || "application/octet-stream",
      ...(headers["content-encoding"] ? { "content-encoding": headers["content-encoding"] } : {}),
      "access-control-allow-origin": "*",
      "cache-control": "no-store",
    });
    res.end(body);
  };
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "access-control-allow-origin": "*" });
      return res.end();
    }
    if (u.pathname === "/api/xnm/raw" && req.method === "POST") {
      const body = await readBody(req);
      const r = await relay("main", MAIN_UPSTREAMS, MAIN_HOST, "/nxnm.php/v7/logs", "POST", body);
      return send(r.status, r.headers, r.body);
    }
    if (u.pathname.startsWith("/api/parse/")) {
      const kind = u.pathname.slice("/api/parse/".length).replace(/[^a-z0-9_]/gi, "");
      if (!kind) return send(400, { "content-type": "text/plain" }, "kind required");
      const target = u.searchParams.get("url") || "";
      const r = await relay(
        "parse",
        PARSE_UPSTREAMS,
        PARSE_HOST,
        `/${kind}?url=${encodeURIComponent(target)}`,
        "GET",
        null,
      );
      return send(r.status, r.headers, r.body);
    }
    if (u.pathname === "/api/img") {
      const target = u.searchParams.get("url") || "";
      let parsed;
      try {
        parsed = new URL(target);
      } catch {
        return send(400, { "content-type": "text/plain" }, "bad image url");
      }
      if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password)
        return send(400, { "content-type": "text/plain" }, "bad image url");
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
        return send(502, { "content-type": "text/plain" }, "image fetch error");
      }
      if (!upstream.ok)
        return send(502, { "content-type": "text/plain" }, "image upstream " + upstream.status);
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
    if ((req.url || "").startsWith("/api/stream/")) {
      const raw = req.url || "";
      const qAt = raw.indexOf("?");
      const pathPart = qAt >= 0 ? raw.slice(0, qAt) : raw;
      const query = qAt >= 0 ? raw.slice(qAt) : "";
      const rest = pathPart.slice("/api/stream/".length);
      const slash = rest.indexOf("/");
      const key = slash < 0 ? rest : rest.slice(0, slash);
      const tail = slash < 0 ? "/" : rest.slice(slash);
      const base = STREAM_HOSTS[key];
      if (!base) return send(404, { "content-type": "text/plain" }, "unknown stream host");
      const headers = {
        "user-agent": STREAM_UA,
        accept: "*/*",
        "accept-encoding": "identity",
        referer: "https://www.baidu.com/",
      };
      if (req.headers.range) headers.range = req.headers.range;
      let upstream;
      try {
        upstream = await fetch(base + tail + query, { headers, redirect: "follow" });
      } catch (e) {
        return send(502, { "content-type": "text/plain" }, "stream upstream error: " + String(e.message || e));
      }
      if (!upstream.ok) {
        return send(502, { "content-type": "text/plain" }, "stream upstream " + upstream.status);
      }
      const out = {
        "content-type": upstream.headers.get("content-type") || "application/octet-stream",
        "accept-ranges": upstream.headers.get("accept-ranges") || "bytes",
        "access-control-allow-origin": "*",
        "cache-control": "no-store",
      };
      const len = upstream.headers.get("content-length");
      if (len) out["content-length"] = len;
      const cr = upstream.headers.get("content-range");
      if (cr) out["content-range"] = cr;
      res.writeHead(upstream.status, out);
      if (upstream.body) Readable.fromWeb(upstream.body).pipe(res);
      else res.end();
      return;
    }
    if (u.pathname === "/api/jx") {
      const target = u.searchParams.get("url") || "";
      const r = await relay(
        "jx",
        ["jx.alibabacloud.vip"],
        "jx.alibabacloud.vip",
        `/jx?url=${encodeURIComponent(target)}`,
        "GET",
        null,
      );
      return send(r.status, r.headers, r.body);
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  } catch (e) {
    res.writeHead(502, { "content-type": "text/plain", "access-control-allow-origin": "*" });
    res.end("relay error: " + String(e.message || e));
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`xnm relay on ${PORT}`));
