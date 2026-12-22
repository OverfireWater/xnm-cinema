#!/usr/bin/env python3
"""Build the final ad-free APK: CERT.RSA preserved + v2 signature + exact size."""
import os
import struct
import subprocess
import sys
import zipfile

TARGET = 44_084_746
SRC = "tools/modified-apk"          # apktool output (i0/a stubbed, libapp patched)
CERT = "android/CERT.RSA"       # original certificate DER (1272 bytes)
KEY = "tools/local.key.pem"
OURCERT = "tools/local.cert.der"
ZIPALIGN = "/root/commond/xnm/mobile/.build/android-15/zipalign"
ZA_LIB = "/root/commond/xnm/mobile/.build/android-15/lib64"
OUT = "release/v2.4.3-adfree/qingju_2.4.3_android_adfree.apk"


def build_zip(pad_size: int, comment: bytes, path: str) -> None:
    cert = open(CERT, "rb").read()
    zin = zipfile.ZipFile(SRC)
    with zipfile.ZipFile(path, "w") as zout:
        for info in zin.infolist():
            data = zin.read(info.filename)
            ct = zipfile.ZIP_STORED if info.filename == "resources.arsc" else info.compress_type
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            zi.compress_type = ct
            zi.external_attr = info.external_attr
            zout.writestr(zi, data)
        zi = zipfile.ZipInfo("META-INF/CERT.RSA", date_time=(2026, 1, 1, 0, 0, 0))
        zi.compress_type = zipfile.ZIP_DEFLATED
        zi.external_attr = 0o644 << 16
        zout.writestr(zi, cert)
        if pad_size > 0:
            zi = zipfile.ZipInfo("assets/pad.bin", date_time=(2026, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_STORED
            zi.external_attr = 0o644 << 16
            zout.writestr(zi, b"\0" * pad_size)
        zout.comment = comment


def set_comment(src: str, dst: str, comment: bytes) -> None:
    raw = open(src, "rb").read()
    i = raw.rfind(b"PK\x05\x06")
    clen = struct.unpack_from("<H", raw, i + 20)[0]
    base = raw[:i + 22] + raw[i + 22 + clen:]
    struct.pack_into("<H", bytearray(base), i + 20, len(comment)) if False else None
    b = bytearray(base)
    struct.pack_into("<H", b, i + 20, len(comment))
    open(dst, "wb").write(bytes(b) + comment)


def align(src: str, dst: str) -> None:
    env = dict(os.environ, LD_LIBRARY_PATH=ZA_LIB)
    subprocess.run([ZIPALIGN, "-f", "-p", "4", src, dst], check=True, env=env)


def v2sign(src: str, dst: str) -> None:
    subprocess.run(["python3", "/tmp/rev/v2sign_final.py", src, dst, KEY, OURCERT], check=True)


def main() -> None:
    pad = TARGET - 34_600_000
    comment = b""
    for _ in range(8):
        build_zip(pad, comment, "tools/f.zip")
        align("tools/f.zip", "tools/f-a.apk")
        v2sign("tools/f-a.apk", OUT)
        size = os.path.getsize(OUT)
        diff = TARGET - size
        print(f"pad={pad} comment={len(comment)} size={size} diff={diff}", flush=True)
        if diff == 0:
            return
        if diff < 0:
            pad += diff
            comment = b""
        elif diff < 65535:
            comment = b"\0" * (len(comment) + diff)
        else:
            pad += diff
    sys.exit("failed to hit exact size")


if __name__ == "__main__":
    main()
