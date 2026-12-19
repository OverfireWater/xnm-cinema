import { aesCbcDecrypt, aesCbcEncrypt } from "./aesFallback";

/**
 * 小柠檬原版接口的前端实现：请求加密、响应解密、加密线路解析。
 *
 * 全部计算都在浏览器里完成，只需要同源的反向代理转发（nginx / Go / WebView）：
 *   - POST /api/xnm/raw        → http://b6cd3b470.xnm102.com:12345/nxnm.php/v7/logs
 *   - GET  /api/parse/{kind}   → http://b379b620a.appjx002.com:12345/{kind}?url=...
 *   - GET  /api/jx             → http://jx.alibabacloud.vip/jx?url=...
 * 跨域和自定义请求头由代理补齐，浏览器不直接连源站。
 */

const XNM_KEY_HEX = "ec4a942193a76dbdeb25362c9bb6a1f4";
export const XNM_HEADERS = {
  "user-agent": "Dart/3.13 (dart:io)",
  version: "2.2.1",
  "version-number": "121",
  "pk-id": "com.jinrisyxj.measure.xnme",
  "build-time": "1792425247488",
  platform: "android",
  "platform-version":
    "sdk_gphone_x86_64-userdebug 11 RSR1.210722.013.A2 10067904 dev-keys",
  "content-type": "text/plain",
};

/** 详情接口必须带 Apk 签名信息，否则服务端返回“破解版本”拦截页 */
export const SIGN_MD5 = "1dda11e52ac41872c38e906c12f8d67c";
export const APK_LENGTH = 44084746;
export const APK_PATH =
  "/data/app/~~evykSgV77RBHeiDrRMCf0g==/com.jinrisyxj.measure.xnme-R6OKVqr3PYJASERNu09GJA==/base.apk";

const RAW_ENDPOINT = "/api/xnm/raw";
const CODE_KIND = {
  BBA: "btjson",
  NBY: "xmy",
  co: "kafei",
  co_egg: "kafei",
  YKTX: "jx",
};

const PARSE_ENDPOINTS = {
  btjson: "/api/parse/btjson",
  xmy: "/api/parse/xmy",
  kafei: "/api/parse/kafei",
  qcb: "/api/parse/qcb",
  jx: "/api/jx",
};

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");
/* 局域网 HTTP 不是安全上下文，crypto.subtle 不可用时走纯 JS AES 等价实现 */
const HAS_SUBTLE = typeof crypto !== "undefined" && !!crypto.subtle;

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++)
    out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

const KEY_BYTES = hexToBytes(XNM_KEY_HEX);
let cryptoKeyPromise = null;
function cryptoKey() {
  if (!cryptoKeyPromise)
    cryptoKeyPromise = crypto.subtle.importKey(
      "raw",
      KEY_BYTES,
      { name: "AES-CBC" },
      false,
      ["encrypt", "decrypt"],
    );
  return cryptoKeyPromise;
}

async function aesDecrypt(cipher, iv) {
  if (!HAS_SUBTLE) return aesCbcDecrypt(KEY_BYTES, cipher, iv);
  const key = await cryptoKey();
  const out = await crypto.subtle.decrypt(
    { name: "AES-CBC", iv },
    key,
    cipher,
  );
  return new Uint8Array(out);
}

async function aesEncrypt(plain, iv) {
  if (!HAS_SUBTLE) return aesCbcEncrypt(KEY_BYTES, plain, iv);
  const key = await cryptoKey();
  const out = await crypto.subtle.encrypt({ name: "AES-CBC", iv }, key, plain);
  return new Uint8Array(out);
}

function bytesToB64(bytes, urlsafe) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const b64 = btoa(s);
  return urlsafe ? b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : b64;
}

function b64ToBytes(text) {
  // 服务端会把 A 段的 '=' 填充丢掉，拼在 B 段前面时 '=' 会出现在中间；
  // 与 Python 客户端的 b64decode 一致：忽略非字母表字符后再补填充。
  const s = String(text || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/[^A-Za-z0-9+/]/g, "");
  const pad = s + "=".repeat((4 - (s.length % 4)) % 4);
  let raw;
  try {
    raw = atob(pad);
  } catch {
    return null;
  }
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const concat = (...parts) => {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

const ZERO_IV = new Uint8Array(16);

/** 请求体：base64url(IV(16) + AES-128-CBC/PKCS7(JSON)) */
async function seal(payload) {
  const iv = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(iv);
  else for (let i = 0; i < 16; i++) iv[i] = Math.floor(Math.random() * 256);
  const plain = enc.encode(
    JSON.stringify({ ...payload, csrf: Date.now() }),
  );
  return bytesToB64(concat(iv, await aesEncrypt(plain, iv)), true);
}

async function postRaw(body, attempts = 4) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(RAW_ENDPOINT, {
        method: "POST",
        headers: { "content-type": "text/plain; charset=latin1" },
        body,
      });
      if (!res.ok) {
        last = new Error(`服务请求失败（HTTP ${res.status}）`);
      } else {
        const buf = await res.arrayBuffer();
        return dec.decode(new Uint8Array(buf));
      }
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, 220 * (i + 1)));
  }
  throw last || new Error("服务请求失败，请稍后重试");
}

/**
 * 信封切分：base64(长度表) + base64(12 字节头 + 密文) + 24 字符尾巴。
 *
 * 与 Python 客户端一致：从 4 开始逐字符推进切点，取「长度表合法 + 去掉 12 字节头
 * 后能被 16 整除 + 首段明文含 vod/page/total」的第一个位置。服务端的长度表
 * 有时被截断成很短的前缀，所以不能取最长合法前缀。
 */
async function splitEnvelope(text) {
  const t = String(text || "").trim();
  if (t.length < 40) return null;
  const keytail = t.slice(-24);
  const body = t.slice(0, -24);
  const limit = Math.min(body.length - 32, 8192);
  for (let i = 4; i <= limit; i++) {
    const head = b64ToBytes(body.slice(0, i));
    if (!head || head.length < 2) continue;
    if (head[0] !== 0x30 || head[1] !== 0x78) continue;
    const table = String.fromCharCode.apply(null, head);
    if (!/^(0x[0-9a-f]+)+$/.test(table)) continue;
    const rest = b64ToBytes(body.slice(i));
    if (!rest || rest.length <= 28) continue;
    if ((rest.length - 12) % 16) continue;
    const pn = Math.floor((rest.length - 12) / 16) * 16;
    if (pn < 16) continue;
    let probe;
    try {
      // WebCrypto 的 AES-CBC 会校验 PKCS7 填充，只能整段解密后再判断；
      // 候选切点通常只有个位数，整段解密的开销可以接受。
      probe = await aesDecrypt(rest.slice(12, 12 + pn), ZERO_IV);
    } catch {
      continue;
    }
    const sample = dec.decode(probe);
    if (
      sample.includes('"vod') ||
      sample.includes('"page"') ||
      sample.includes('"total"') ||
      /^\s*\{"code"/.test(sample)
    )
      return { table, rest, keytail };
  }
  return null;
}

function firstJsonObject(text) {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0,
    inStr = false,
    esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** 从首块被破坏的明文里尽量还原出可用的 JSON 字段 */
function salvage(plain) {
  const text = dec.decode(plain);
  const out = {};
  const detailAt = text.indexOf('"vod_info"');
  if (detailAt >= 0) {
    const candidate = "{" + text.slice(detailAt);
    const obj = firstJsonObject(candidate);
    if (obj && obj.vod_info) return obj;
  }
  const dataAt = text.indexOf('"data":[');
  if (dataAt >= 0) {
    const tail = text.slice(dataAt + 7);
    const end = tail.lastIndexOf('],"total"');
    if (end > 0) {
      try {
        out.data = JSON.parse(tail.slice(0, end + 1));
      } catch {
        out.data = [];
      }
    }
  }
  const total = text.match(/"total":(\d+)/);
  if (total) out.total = Number(total[1]);
  const page = text.match(/"page":(\d+),"pagecount":(\d+)/);
  if (page) {
    out.page = Number(page[1]);
    out.pagecount = Number(page[2]);
  }
  return out;
}

/**
 * 通用响应解析：优先按 vod/page/total 结构，否则按 JSON 对象整体解析
 * （评论、配置等接口的明文是完整 JSON）。
 */
function parsePlain(plain) {
  const obj = salvage(plain);
  if (obj.vod_info || obj.data || obj.total) return obj;
  const text = dec.decode(plain);
  const start = text.indexOf("{");
  if (start >= 0) {
    const o = firstJsonObject(text.slice(start));
    if (o && typeof o === "object") return o;
  }
  return obj;
}

async function open(text) {
  const env = await splitEnvelope(text);
  if (!env) return {};
  const r = env.rest.length % 16;
  const cuts = [12];
  for (const c of r === 0 ? [16, 0, r] : [r]) if (!cuts.includes(c)) cuts.push(c);
  for (const cut of cuts) {
    if ((env.rest.length - cut) % 16) continue;
    const n = Math.floor((env.rest.length - cut) / 16) * 16;
    if (n <= 0) continue;
    let plain;
    try {
      plain = await aesDecrypt(env.rest.slice(cut, cut + n), ZERO_IV);
    } catch {
      continue;
    }
    const obj = parsePlain(plain);
    if (obj.vod_info || obj.data || obj.total || obj.code) return obj;
  }
  return {};
}

async function openJson(text) {
  const t = String(text || "").trim();
  if (/^\s*\{/.test(t)) {
    try {
      return JSON.parse(t);
    } catch {
      return {};
    }
  }
  const env = await splitEnvelope(t);
  if (!env) return {};
  const n = Math.floor((env.rest.length - 12) / 16) * 16;
  try {
    const plain = await aesDecrypt(env.rest.slice(12, 12 + n), ZERO_IV);
    const text = dec.decode(plain);
    const start = text.indexOf("{");
    const o = firstJsonObject(text.slice(start));
    if (o && typeof o === "object") return o;
  } catch {}
  return open(t);
}

export async function call(method, data) {
  return open(await postRaw(await seal({ method, data })));
}

/** 评论、配置等返回完整 JSON 的接口 */
export async function callJson(method, data) {
  return openJson(await postRaw(await seal({ method, data })));
}

export const videoList = (tid, pg = 1, order = "最新") =>
  call("video_list", {
    pg,
    tid,
    class: "",
    area: "",
    lang: "",
    year: "",
    order,
    token: "",
  });

/* ------------------------- 评论 ------------------------- */
export const commentList = (vid, pg = 1) =>
  callJson("comment_list", { vid, pg, token: "" });

export const search = (text) => searchPage(text, 1);

export const searchPage = (text, pg = 1) =>
  call("search", { pg, text, token: "" });

export const videoDetail = (id) =>
  call("video_detail", {
    id,
    "sign_md5": SIGN_MD5,
    apk_path: APK_PATH,
    apk_length: APK_LENGTH,
    token: "",
  });

/** 详情里的 vod_url_with_player → 前端可直接消费的线路表 */
export function toLines(detail) {
  const lines = {};
  for (const line of (detail?.vod_info || {}).vod_url_with_player || []) {
    const episodes = [];
    for (const seg of String(line.url || "").split("#")) {
      const at = seg.indexOf("$");
      if (at > 0)
        episodes.push({
          name: seg.slice(0, at).trim(),
          url: seg.slice(at + 1).trim(),
        });
    }
    lines[line.name || line.code] = {
      code: line.code,
      secret: !!line.parse_secret,
      parseApi: line.parse_api || "",
      episodes,
    };
  }
  return lines;
}

/** 逐边界解出 secret_parse_api_url 响应里所有可读明文候选 */
async function plainCandidates(text) {
  const t = String(text || "").trim();
  const out = [];
  if (t.length <= 40) return out;
  const body = t.slice(0, -24);
  for (let i = 4; i < body.length - 32; i++) {
    const head = b64ToBytes(body.slice(0, i));
    if (!head || head[0] !== 0x30 || head[1] !== 0x78) continue; // "0x"
    const table = String.fromCharCode.apply(null, head);
    if (!/^(0x[0-9a-f]+)+$/.test(table)) continue;
    const rest = b64ToBytes(body.slice(i));
    if (!rest || rest.length < 32) continue;
    const cuts = [rest.length % 16];
    if (rest.length % 16 === 0) cuts.push(16);
    for (const cut of cuts) {
      const n = Math.floor((rest.length - cut) / 16) * 16;
      if (n < 32) continue;
      const cipher = rest.slice(cut, cut + n);
      let plain;
      try {
        plain = await aesDecrypt(cipher, ZERO_IV);
      } catch {
        continue;
      }
      const pad = plain[plain.length - 1];
      const clean =
        pad >= 1 && pad <= 16 && plain.length > pad
          ? plain.slice(0, plain.length - pad)
          : plain;
      out.push(dec.decode(clean));
    }
  }
  return out;
}

/** 按详情给出的 parse_api 推断同源转发路径 */
function parseEndpoint(code, api) {
  const m = String(api || "").match(/^https?:\/\/[^/]+\/([a-z0-9_]+)/i);
  const kind = (m ? m[1] : CODE_KIND[code] || "").toLowerCase();
  if (!kind) return null;
  return PARSE_ENDPOINTS[kind] || `/api/parse/${kind}`;
}

async function askParseOnce(code, api, param) {
  const base = parseEndpoint(code, api);
  if (!base) throw new Error(`未知解析接口：${code}`);
  const sep = base.includes("?") ? "&" : "?";
  const res = await fetch(`${base}${sep}url=${encodeURIComponent(param)}`);
  if (!res.ok) throw new Error(`解析接口 HTTP ${res.status}`);
  const text = await res.text();
  let obj = null;
  try {
    obj = JSON.parse(text);
  } catch {}
  if (obj && obj.url) return obj.url;
  throw new Error(`解析接口未返回地址：${text.slice(0, 120)}`);
}

async function askParse(code, api, param, retries = 1) {
  let last;
  for (let i = 0; i < retries; i++) {
    try {
      return await askParseOnce(code, api, param);
    } catch (e) {
      last = e;
      if (i + 1 < retries) await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw last;
}

/** 主接口只要拿到「比较长」的那一段就够用，parse_api 会给出真实判断 */
async function secretParam(token, code, api) {
  for (let round = 0; round < 12; round++) {
    const text = await postRaw(
      await seal({
        method: "secret_parse_api_url",
        data: { url: token, player_code: code, token: "" },
      }),
    );
    const found = new Set();
    for (const plain of await plainCandidates(text)) {
      for (const m of plain.matchAll(/"data":"([A-Za-z0-9+/=_-]{40,})"/g))
        found.add(m[1]);
      for (const m of plain.matchAll(/[A-Za-z0-9+/]{40,}={0,2}/g))
        found.add(m[0]);
    }
    const vals = [...found].sort((a, b) => b.length - a.length);
    for (const v of vals.slice(0, 3)) {
      try {
        return await askParse(code, api, v);
      } catch {}
    }
  }
  throw new Error(`解析 ${code} 失败`);
}

/** 源站宿主机 → 容器内 nginx 的同源代理前缀 */
const STREAM_ROUTES = [
  ["svip.tyghyj.com", "/api/stream/svip"],
  ["omts.tc.qq.com", "/api/stream/qq"],
  ["log.alibabacloud.vip", "/api/stream/ali"],
  ["1f.youku.icu", "/api/stream/yk"],
  ["v.cdnlz14.com", "/api/stream/cdnlz"],
  ["vip.ffzy-plays.com", "/api/stream/ffzy"],
  ["43.248.96.62:9090", "/api/stream/nby"],
  ["111.170.9.17:9090", "/api/stream/nby"],
  ["111.170.141.203:9090", "/api/stream/nby"],
];

function streamProxyFor(absUrl) {
  const u = new URL(absUrl);
  const hit = STREAM_ROUTES.find(
    ([host]) => u.host === host || u.hostname === host,
  );
  let route = hit?.[1];
  // NBY 会轮换边缘 IP，只保留端口识别，由代理侧补回固定后端
  if (!route && u.port === "9090" && /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname))
    route = "/api/stream/nby";
  if (!route) return null;
  return route + u.pathname + u.search;
}

/**
 * 浏览器直接取 m3u8 会被源站 CORS 拦住：先经同源代理取回播放列表，
 * 把其中的分片 / 密钥 URI 也换成同源代理地址，再交给 hls.js。
 */
async function makeHlsPlayable(finalUrl) {
  let current = finalUrl;
  let text = "";
  for (let hop = 0; hop < 5; hop++) {
    const proxyPath = streamProxyFor(current);
    if (!proxyPath) throw new Error(`暂不支持代理的播放源：${new URL(current).host}`);
    const res = await fetch(proxyPath);
    if (!res.ok) throw new Error(`播放列表 HTTP ${res.status}`);
    text = await res.text();
    if (/#EXTM3U/.test(text)) break;
  }
  if (!/#EXTM3U/.test(text)) throw new Error("播放列表格式异常");
  const base = current;
  const origin = location.origin;
  const rewrite = (raw) => {
    const abs = new URL(raw, base).toString();
    const p = streamProxyFor(abs);
    return p ? origin + p : abs;
  };
  const out = text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith("#"))
        return line.replace(/URI="([^"]+)"/g, (m, uri) =>
          /^(data:|skd:)/i.test(uri) ? m : 'URI="' + rewrite(uri) + '"',
        );
      return rewrite(t);
    })
    .join("\n");
  const blob = new Blob([out], { type: "application/vnd.apple.mpegurl" });
  return URL.createObjectURL(blob);
}

/**
 * 把详情里的令牌解析成可直接播放的地址。
 * parse_secret=false 的线路（独家①）直接把令牌交给解析接口。
 * 返回 { url, hls }：hls=true 时 url 是浏览器内重写后的 blob 播放列表。
 */
export async function resolvePlayUrl({ token, code, api, secret }) {
  if (!token) throw new Error("缺少播放地址");
  let finalUrl = token;
  if (!/^https?:\/\//.test(token)) {
    finalUrl = secret
      ? await secretParam(token, code, api)
      : await askParse(code, api, token, 5);
  }
  if (/\.m3u8(?:$|[?&#])/i.test(finalUrl) || /getM3u8/i.test(finalUrl)) {
    const url = await makeHlsPlayable(finalUrl);
    return { url, hls: true };
  }
  return { url: finalUrl, hls: false };
}

export const parseApiOf = parseEndpoint;
