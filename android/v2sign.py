#!/usr/bin/env python3
"""APK Signature Scheme v2 signer that leaves every zip entry untouched.

Usage: v2sign_final.py in.apk out.apk key.pem cert.der
"""
import hashlib
import struct
import sys

from Crypto.Hash import SHA256
from Crypto.PublicKey import RSA
from Crypto.Signature import pkcs1_15

MAGIC = b"APK Sig Block 42"
V2_ID = 0x7109871A
ALG = 0x0103


def lp(b: bytes) -> bytes:
    return struct.pack("<I", len(b)) + b


def chunked_all(*sections: bytes) -> bytes:
    chunk = 1 << 20
    digests = []
    for sec in sections:
        for i in range(0, len(sec), chunk):
            blk = sec[i:i + chunk]
            digests.append(hashlib.sha256(b"\xa5" + struct.pack("<I", len(blk)) + blk).digest())
    top = hashlib.sha256()
    top.update(b"\x5a" + struct.pack("<I", len(digests)))
    top.update(b"".join(digests))
    return top.digest()


def sign(src: str, dst: str, key_pem: str, cert_der: str) -> None:
    raw = open(src, "rb").read()
    eocd = raw.rfind(b"PK\x05\x06")
    if eocd < 0:
        raise SystemExit("EOCD not found")
    if raw[eocd + 4:eocd + 6] != b"\x00\x00":
        raise SystemExit("multi-disk zip not supported")
    cd_size = struct.unpack_from("<I", raw, eocd + 12)[0]
    cd_off = struct.unpack_from("<I", raw, eocd + 16)[0]
    clen = struct.unpack_from("<H", raw, eocd + 20)[0]
    comment = raw[eocd + 22:eocd + 22 + clen]
    if raw[cd_off - 16:cd_off] == MAGIC:
        raise SystemExit("input already has an APK Signing Block")

    entries = raw[:cd_off]
    cd = raw[cd_off:cd_off + cd_size]

    def eocd_at(offset: int) -> bytes:
        e = bytearray(raw[eocd:eocd + 22])
        struct.pack_into("<I", e, 16, offset)
        return bytes(e) + comment

    key = RSA.import_key(open(key_pem, "rb").read())
    pub = key.publickey().export_key(format="DER")
    cert = open(cert_der, "rb").read()

    block = b""
    for _ in range(5):
        digest = chunked_all(entries, cd, eocd_at(len(entries)))
        digest_rec = struct.pack("<I", ALG) + struct.pack("<I", len(digest)) + digest
        digests_field = lp(lp(digest_rec))
        certs_field = lp(lp(cert))
        attrs_field = b"\x00" * 8
        signed_data = digests_field + certs_field + attrs_field
        sig = pkcs1_15.new(key).sign(SHA256.new(signed_data))
        sig_rec = struct.pack("<I", ALG) + struct.pack("<I", len(sig)) + sig
        sigs_field = lp(lp(sig_rec))
        signer = lp(signed_data) + sigs_field + lp(pub)
        v2 = lp(lp(signer))
        pairs = struct.pack("<Q", len(v2) + 4) + struct.pack("<I", V2_ID) + v2
        body = pairs + struct.pack("<Q", len(pairs) + 8 + 16) + MAGIC
        new_block = struct.pack("<Q", len(body)) + body
        if len(new_block) == len(block):
            break
        block = new_block
    block = new_block

    out = entries + block + cd + eocd_at(len(entries) + len(block))
    open(dst, "wb").write(out)


if __name__ == "__main__":
    sign(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4])
