// 小柠檬原版搜索接口的本地 HTTP 代理：把 /api/search、/api/detail 转给 Python 客户端。
// 起法：node app/search_api.mjs   （需要 tools/venv 装的 pycryptodome）
import http from "node:http";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const py = path.join(root, "tools/venv/bin/python");
const script = path.join(root, "tools/xnm_cli.py");

function runPy(args) {
  return new Promise((resolve, reject) => {
    execFile(py, [script, ...args], { cwd: root, timeout: 40000, maxBuffer: 1 << 26 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error("bad json: " + stdout.slice(0, 200)));
      }
    });
  });
}

const norm = (s) => String(s || "").normalize("NFKC").toLowerCase();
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
      send(404, { error: "not found" });
    } catch (e) {
      send(502, { error: String(e.message || e) });
    }
  })
  .listen(8901, "127.0.0.1", () => console.log("xnm search api on 8901"));
