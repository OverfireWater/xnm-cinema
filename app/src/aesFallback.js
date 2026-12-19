/**
 * 纯 JS AES-128-CBC / PKCS#7。
 * 局域网 HTTP 地址不是安全上下文，浏览器不提供 crypto.subtle，
 * 这里作为 WebCrypto 不可用时的等价实现，保证加密接口仍可用。
 */
function gfMul(a, b) {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    const hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1b;
    b >>= 1;
  }
  return p & 0xff;
}

function gfInv(a) {
  if (!a) return 0;
  let r = 1;
  for (let i = 0; i < 254; i++) r = gfMul(r, a);
  return r;
}

const SBOX = new Uint8Array(256);
const INV_SBOX = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const inv = gfInv(i);
  let s = inv;
  for (let k = 1; k <= 4; k++) s ^= ((inv << k) | (inv >> (8 - k))) & 0xff;
  s ^= 0x63;
  SBOX[i] = s;
  INV_SBOX[s] = i;
}

const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

function expandKey(key) {
  if (key.length !== 16) throw new Error("AES-128 需要 16 字节密钥");
  const rk = new Uint8Array(176);
  rk.set(key);
  let bytes = 16;
  let rcon = 0;
  while (bytes < 176) {
    let t0 = rk[bytes - 4];
    let t1 = rk[bytes - 3];
    let t2 = rk[bytes - 2];
    let t3 = rk[bytes - 1];
    if (bytes % 16 === 0) {
      const tmp = t0;
      t0 = SBOX[t1] ^ RCON[rcon++];
      t1 = SBOX[t2];
      t2 = SBOX[t3];
      t3 = SBOX[tmp];
    }
    rk[bytes] = rk[bytes - 16] ^ t0;
    rk[bytes + 1] = rk[bytes - 15] ^ t1;
    rk[bytes + 2] = rk[bytes - 14] ^ t2;
    rk[bytes + 3] = rk[bytes - 13] ^ t3;
    bytes += 4;
  }
  return rk;
}

function addRoundKey(s, rk, round) {
  const off = round * 16;
  for (let i = 0; i < 16; i++) s[i] ^= rk[off + i];
}

function shiftRows(s) {
  const t = s.slice();
  for (let r = 1; r < 4; r++)
    for (let c = 0; c < 4; c++) s[r + 4 * c] = t[r + 4 * ((c + r) % 4)];
}

function invShiftRows(s) {
  const t = s.slice();
  for (let r = 1; r < 4; r++)
    for (let c = 0; c < 4; c++) s[r + 4 * c] = t[r + 4 * ((c - r + 4) % 4)];
}

function subBytes(s) {
  for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
}

function invSubBytes(s) {
  for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]];
}

function mixColumns(s) {
  for (let c = 0; c < 4; c++) {
    const i = 4 * c;
    const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
    s[i] = gfMul(a0, 2) ^ gfMul(a1, 3) ^ a2 ^ a3;
    s[i + 1] = a0 ^ gfMul(a1, 2) ^ gfMul(a2, 3) ^ a3;
    s[i + 2] = a0 ^ a1 ^ gfMul(a2, 2) ^ gfMul(a3, 3);
    s[i + 3] = gfMul(a0, 3) ^ a1 ^ a2 ^ gfMul(a3, 2);
  }
}

function invMixColumns(s) {
  for (let c = 0; c < 4; c++) {
    const i = 4 * c;
    const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
    s[i] = gfMul(a0, 14) ^ gfMul(a1, 11) ^ gfMul(a2, 13) ^ gfMul(a3, 9);
    s[i + 1] = gfMul(a0, 9) ^ gfMul(a1, 14) ^ gfMul(a2, 11) ^ gfMul(a3, 13);
    s[i + 2] = gfMul(a0, 13) ^ gfMul(a1, 9) ^ gfMul(a2, 14) ^ gfMul(a3, 11);
    s[i + 3] = gfMul(a0, 11) ^ gfMul(a1, 13) ^ gfMul(a2, 9) ^ gfMul(a3, 14);
  }
}

function encryptBlock(block, rk) {
  const s = block.slice();
  addRoundKey(s, rk, 0);
  for (let r = 1; r < 10; r++) {
    subBytes(s);
    shiftRows(s);
    mixColumns(s);
    addRoundKey(s, rk, r);
  }
  subBytes(s);
  shiftRows(s);
  addRoundKey(s, rk, 10);
  return s;
}

function decryptBlock(block, rk) {
  const s = block.slice();
  addRoundKey(s, rk, 10);
  for (let r = 9; r > 0; r--) {
    invShiftRows(s);
    invSubBytes(s);
    addRoundKey(s, rk, r);
    invMixColumns(s);
  }
  invShiftRows(s);
  invSubBytes(s);
  addRoundKey(s, rk, 0);
  return s;
}

export function aesCbcDecrypt(key, cipher, iv) {
  if (!cipher || cipher.length % 16 !== 0) throw new Error("密文长度无效");
  const rk = expandKey(key);
  const out = new Uint8Array(cipher.length);
  let prev = iv.slice(0, 16);
  for (let off = 0; off < cipher.length; off += 16) {
    const block = cipher.subarray(off, off + 16);
    const dec = decryptBlock(block, rk);
    for (let i = 0; i < 16; i++) out[off + i] = dec[i] ^ prev[i];
    prev = block;
  }
  const pad = out[out.length - 1];
  if (pad < 1 || pad > 16) throw new Error("填充无效");
  for (let i = out.length - pad; i < out.length; i++) {
    if (out[i] !== pad) throw new Error("填充无效");
  }
  return out.slice(0, out.length - pad);
}

export function aesCbcEncrypt(key, plain, iv) {
  const rk = expandKey(key);
  const pad = 16 - (plain.length % 16);
  const data = new Uint8Array(plain.length + pad);
  data.set(plain);
  data.fill(pad, plain.length);
  const out = new Uint8Array(data.length);
  let prev = iv.slice(0, 16);
  for (let off = 0; off < data.length; off += 16) {
    const block = data.subarray(off, off + 16).slice();
    for (let i = 0; i < 16; i++) block[i] ^= prev[i];
    const enc = encryptBlock(block, rk);
    out.set(enc, off);
    prev = enc;
  }
  return out;
}
