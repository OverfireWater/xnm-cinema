"""小柠檬原版接口客户端：AES-128-CBC，请求 IV 前置，响应固定零 IV + 12 字节头。"""
import base64, json, re, time, urllib.request
from Crypto.Cipher import AES
from Crypto.Util.Padding import pad, unpad

KEY = bytes.fromhex("ec4a942193a76dbdeb25362c9bb6a1f4")
HOST = "http://b6cd3b470.xnm102.com:12345/nxnm.php/v7/logs"
UA = {
    "user-agent": "Dart/3.13 (dart:io)",
    "version": "2.2.1",
    "accept-encoding": "gzip",
    "version-number": "121",
    "content-type": "text/plain",
    "pk-id": "com.jinrisyxj.measure.xnme",
    "build-time": "1792425247488",
    "platform": "android",
    "platform-version": "sdk_gphone_x86_64-userdebug 11 RSR1.210722.013.A2 10067904 dev-keys",
}


def b64e(b):
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def b64d(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def encrypt(obj, iv=None):
    iv = iv or __import__("os").urandom(16)
    return b64e(iv + AES.new(KEY, AES.MODE_CBC, iv=iv).encrypt(pad(json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode(), 16)))


def _b64(s):
    s = s.strip().replace("-", "+").replace("_", "/")
    return base64.b64decode(s + "=" * (-len(s) % 4))


def _b64(s):
    s = s.strip().replace("-", "+").replace("_", "/")
    return base64.b64decode(s + "=" * (-len(s) % 4))


def _split_env(text):
    """把响应拆成 (长度表文本, B 段字节, keytail)。

    服务端把 A 段（base64 编码的长度表）+ B 段（base64 密文）+ 24 字符尾巴 直接拼接，
    A 段自身的 '=' 填充可能缺失，因此按"B 段满足 (len-12)%16==0 且明文含 key 字段"反推边界。
    """
    t = text.strip()
    if len(t) < 40:
        return None, b"", ""
    keytail = t[-24:]
    body = t[:-24]
    best = None
    for i in range(4, len(body) - 32):
        rest = body[i:]
        try:
            raw = _b64(rest)
        except Exception:
            continue
        if len(raw) <= 28 or (len(raw) - 12) % 16:
            continue
        try:
            table = _b64(body[:i]).decode("latin1")
        except Exception:
            continue
        if not table.startswith("0x"):
            continue
        if not re.fullmatch(r"(0x[0-9a-f]+)+", table):
            continue
        n = (len(raw) - 12) // 16 * 16
        probe = AES.new(KEY, AES.MODE_CBC, iv=b"\0" * 16).decrypt(raw[12 : 12 + n])
        if b'"vod' in probe or b'"page"' in probe or b'"total"' in probe:
            best = (table, raw, keytail)
            break
    if best is None:
        return None, b"", keytail
    return best


def decrypt_resp(text):
    """解密服务端信封：B 段 = 12 字节服务端头 + AES-128-CBC(IV 全零) 密文。

    首块被零 IV 覆盖，故从 '"data":[' 起解析数组，page/pagecount 由残余文本回填。
    """
    table, body, keytail = _split_env(text)
    if table is None or len(body) <= 28:
        return {}
    n = (len(body) - 12) // 16 * 16
    if n <= 0:
        return {}
    plain = AES.new(KEY, AES.MODE_CBC, iv=b"\0" * 16).decrypt(body[12 : 12 + n])
    try:
        plain = unpad(plain, 16)
    except ValueError:
        pass
    out = {}
    # 详情类响应：顶层直接是 {"vod_info":..,"vod_history":..}
    di = plain.find(b'{"vod_info"')
    if di < 0:
        di = plain.find(b'"vod_info"')
    if di >= 0:
        text = plain[di:].decode("utf-8", "replace")
        if not text.startswith("{"):
            text = "{" + text
        try:
            obj, _ = json.JSONDecoder().raw_decode(text)
            if "vod_info" in obj:
                return obj
        except Exception:
            pass
    idx = plain.find(b'"data":[')
    if idx < 0:
        idx = plain.find(b'"vod_id"')
        if idx > 0:
            arr = plain[idx:]
            end = arr.rfind(b'],"total"')
            if end > 0:
                try:
                    out["data"] = json.loads(b"[" + arr[: end + 1])
                except Exception:
                    out["data"] = []
    else:
        arr = plain[idx + 7 :]
        end = arr.rfind(b'],"total"')
        if end > 0:
            try:
                out["data"] = json.loads(arr[: end + 1])
            except Exception:
                out["data"] = []
    m2 = re.search(rb'"total":(\d+)', plain)
    if m2:
        out["total"] = int(m2.group(1))
    mm = re.search(rb'"page":(\d+),"pagecount":(\d+)', plain)
    if mm:
        out = {"page": int(mm.group(1)), "pagecount": int(mm.group(2)), **out}
    return out


def call(method, data, timeout=15):
    payload = {"method": method, "data": data, "csrf": int(time.time() * 1000)}
    req = urllib.request.Request(HOST, data=encrypt(payload).encode(), headers=UA, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
    if raw[:2] == b"\x1f\x8b":
        import gzip
        raw = gzip.decompress(raw)
    return decrypt_resp(raw.decode("latin1").strip())


def search(text, pg=1):
    return call("search", {"pg": pg, "text": text, "token": ""})


def video_list(tid=21, pg=1, order="最新", **kw):
    return call("video_list", {"pg": pg, "tid": tid, "class": "", "area": "", "lang": "", "year": "", "order": order, **kw})


def video_detail(vid):
    return call("video_detail", {"id": vid, "token": ""})


if __name__ == "__main__":
    import sys
    kw = sys.argv[1] if len(sys.argv) > 1 else "仙逆"
    r = search(kw)
    print(json.dumps(r, ensure_ascii=False)[:1500])


# ---- 详情与播放源 ----
APK_PATH = "/data/app/~~evykSgV77RBHeiDrRMCf0g==/com.jinrisyxj.measure.xnme-R6OKVqr3PYJASERNu09GJA==/base.apk"
SIGN_MD5 = "1dda11e52ac41872c38e906c12f8d67c"
APK_LENGTH = 44084746


def video_detail(vid, apk_path=APK_PATH):
    """详情。必须带签名与 APK 信息，否则服务端返回"破解版本"拦截页。"""
    data = {"id": vid, "sign_md5": SIGN_MD5, "apk_path": apk_path, "apk_length": APK_LENGTH, "token": ""}
    return call("video_detail", data, timeout=40)


def parse_detail(payload_json):
    """把详情响应里的 vod_url_with_player 展开成 {线路名: [(集名, 地址)]}。"""
    vi = (payload_json or {}).get("vod_info") or {}
    out = {}
    for line in vi.get("vod_url_with_player") or []:
        eps = []
        for seg in (line.get("url") or "").split("#"):
            if not seg:
                continue
            idx = seg.find("$")
            if idx < 0:
                continue
            eps.append((seg[:idx].strip(), seg[idx + 1 :].strip()))
        out[line.get("name") or line.get("code")] = {
            "code": line.get("code"),
            "secret": bool(line.get("parse_secret")),
            "parse_api": line.get("parse_api"),
            "episodes": eps,
        }
    return out
