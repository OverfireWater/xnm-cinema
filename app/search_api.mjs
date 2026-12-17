// 本地搜索结果接口：优先返回原版堆解析出的真实条目快照。
import http from "node:http";
import { readFileSync } from "node:fs";
const rows = JSON.parse(
  readFileSync(new URL("./src/search_results.json", import.meta.url), "utf8"),
).map((x) => ({ ...x, episodes: x.episodes?.length ? x.episodes : [] }));
const norm = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/[\s·.，,：:《》【】[\]（）()_-]+/g, "");
http
  .createServer((req, res) => {
    const u = new URL(req.url, "http://localhost");
    if (u.pathname !== "/api/search") {
      res.writeHead(404, { "content-type": "application/json" });
      return res.end('{"items":[]}');
    }
    const q = norm(u.searchParams.get("q") || "");
    const items = !q
      ? []
      : rows
          .map((x) => {
            const t = norm(x.title);
            const score = t === q ? 100 : t.includes(q) ? 80 : norm(x.actor + x.area + x.lang).includes(q) ? 40 : 0;
            return { x, score };
          })
          .filter((r) => r.score)
          .sort((a, b) => b.score - a.score)
          .slice(0, 60)
          .map((r) => r.x);
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
    res.end(JSON.stringify({ items }));
  })
  .listen(8901, "127.0.0.1", () => console.log("search api on 8901"));
