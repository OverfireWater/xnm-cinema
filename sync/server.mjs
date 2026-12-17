import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
process.umask(0o077);
const db = new DatabaseSync(
  process.env.XNM_DB || fileURLToPath(new URL("./xnm.db", import.meta.url)),
);
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS accounts(name TEXT PRIMARY KEY,token TEXT UNIQUE NOT NULL,backup TEXT,updated INTEGER);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,room TEXT,author TEXT,body TEXT,created INTEGER);
CREATE INDEX IF NOT EXISTS timeline ON messages(room,id);
CREATE TABLE IF NOT EXISTS views(item TEXT,account TEXT,day TEXT,amount INTEGER DEFAULT 1,PRIMARY KEY(item,account,day));`);
const hash = (s) => createHash("sha256").update(s).digest("hex");
const [mode, ...args] = process.argv.slice(2);
const post = (room, name, body) =>
  db
    .prepare("INSERT INTO messages(room,author,body,created) VALUES(?,?,?,?)")
    .run(room, name, body, Date.now());
if (mode === "account") {
  const name = args[0];
  if (!name || name.length > 32) throw Error("请指定 1 至 32 字的用户昵称");
  const code = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO accounts(name,token) VALUES(?,?)").run(
    name,
    hash(code),
  );
  console.log(code);
  process.exit(0);
}
if (mode === "announce") {
  if (!args.length) throw Error("请输入消息");
  post("announcements", "系统", args.join(" ").slice(0, 1000));
  process.exit(0);
}
if (mode === "revoke") {
  db.prepare("UPDATE accounts SET token=? WHERE name=?").run(
    hash(randomBytes(32)),
    args[0],
  );
  process.exit(0);
}
const allowed = (
  process.env.XNM_ORIGINS ||
  "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:38157,https://appassets.androidplatform.net"
).split(",");
const limits = new Map();
setInterval(() => limits.clear(), 60000).unref();
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const reply = (status, obj) => {
    res.writeHead(status);
    res.end(JSON.stringify(obj));
  };
  try {
    const origin = req.headers.origin;
    if (origin && !allowed.includes(origin))
      return reply(403, { error: "请在服务端允许此来源" });
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "authorization,content-type");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (req.method === "OPTIONS") return reply(204, {});
    if (req.method !== "POST" || req.url !== "/v1") return reply(404, {});
    const token = req.headers.authorization?.match(
      /^Bearer ([a-f0-9]{64})$/,
    )?.[1];
    const user =
      token &&
      db
        .prepare("SELECT name,updated FROM accounts WHERE token=?")
        .get(hash(token));
    if (!user) return reply(401, { error: "账号密钥无效或已撤销" });
    const { name } = user;
    const n = limits.get(name) || 0;
    if (n >= 200) return reply(429, { error: "请求过于频繁" });
    limits.set(name, n + 1);
    let length = 0,
      chunks = [];
    for await (const part of req) {
      length += part.length;
      if (length > 2000000) return reply(413, { error: "同步数据过大" });
      chunks.push(part);
    }
    const { op, room, text, data, id, day } = JSON.parse(
      Buffer.concat(chunks).toString(),
    );
    if (op === "me") return reply(200, user);
    if (op === "upload" && data && typeof data === "object") {
      db.prepare("UPDATE accounts SET backup=?, updated=? WHERE name=?").run(
        JSON.stringify(data),
        Date.now(),
        name,
      );
      return reply(200, { ok: true });
    }
    if (op === "restore") {
      const row = db
        .prepare("SELECT backup FROM accounts WHERE name=?")
        .get(name);
      return reply(200, { data: JSON.parse(row.backup || "null") });
    }
    if (op === "feed") {
      let list = [];
      try {
        list = JSON.parse(
          readFileSync(new URL("./catalog.json", import.meta.url), "utf8"),
        );
      } catch {}
      return reply(200, { list });
    }
    if (
      op === "views" &&
      typeof day === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(day)
    ) {
      return reply(200, {
        scores: Object.fromEntries(
          db
            .prepare(
              "SELECT item,sum(amount) AS total FROM views WHERE day>=? GROUP BY item ORDER BY total DESC LIMIT 1000",
            )
            .all(day)
            .map((x) => [x.item, x.total]),
        ),
      });
    }
    if (
      op === "watch" &&
      typeof id === "string" &&
      /^[a-z0-9]{8,64}$/i.test(id)
    ) {
      db.prepare(
        "INSERT INTO views(item,account,day) VALUES(?,?,date('now')) ON CONFLICT(item,account,day) DO UPDATE SET amount=amount+1",
      ).run(id, name);
      return reply(200, { ok: true });
    }
    if (
      typeof room === "string" &&
      /^(announcements|requests|movie:[a-z0-9]{8,64})$/.test(room)
    ) {
      if (
        op === "post" &&
        room !== "announcements" &&
        typeof text === "string" &&
        text.trim() &&
        text.length <= 500
      )
        post(room, name, text.trim());
      else if (op === "delete")
        db.prepare(
          "DELETE FROM messages WHERE room=? AND id=? AND author=?",
        ).run(room, id, name);
      else if (op !== "read") return reply(400, { error: "无效消息" });
      return reply(200, {
        rows: db
          .prepare(
            "SELECT id,author,body,created FROM messages WHERE room=? ORDER BY id DESC LIMIT 100",
          )
          .all(room),
      });
    }
    return reply(400, { error: "无效操作" });
  } catch {
    reply(400, { error: "请求处理失败" });
  }
});
server.listen(Number(process.env.PORT || 5188), "127.0.0.1", () =>
  console.log("XNM sync ready on loopback"),
);
