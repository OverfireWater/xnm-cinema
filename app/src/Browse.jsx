import React, { useEffect, useRef, useState } from "react";
import { Poster, SectionHeader, SkeletonList } from "./ui";
import { videoList } from "./xnmCrypto";

export const GENRES = ["首页", "电影", "电视剧", "综艺", "动漫", "儿童", "短剧", "直播"];

/* 原版分类 tid：20 电视剧 / 21 电影 / 22 综艺 / 23 动漫 / 24 儿童 / 26 短剧 / 28 直播 */
export const TID = { 电视剧: 20, 电影: 21, 综艺: 22, 动漫: 23, 儿童: 24, 短剧: 26, 直播: 28 };

const toCard = (it) => ({
  id: "xnm:" + it.vod_id,
  vodId: it.vod_id,
  xnm: true,
  title: it.vod_name || "",
  art: it.vod_pic || "",
  remarks: it.vod_remarks || "",
  genre: it.vod_class || "",
  year: it.vod_year || "",
  area: it.vod_area || "",
  actor: it.vod_actor || "",
  lang: it.vod_lang || "",
});

const cache = new Map();
const memo = (key, fn) => {
  if (!cache.has(key)) {
    const p = fn().then(
      (v) => v,
      (e) => {
        cache.delete(key);
        throw e;
      },
    );
    cache.set(key, p);
  }
  return cache.get(key);
};

export function loadShelf(tid, page = 1, order = "最新") {
  return memo(`${tid}:${page}:${order}`, () => videoList(tid, page, order));
}

function Shelf({ title, tid, onMore, onOpen }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailed(false);
    loadShelf(tid)
      .then((r) => {
        if (!alive) return;
        setRows((r.data || []).slice(0, 6).map(toCard));
      })
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [tid]);
  return (
    <>
      <SectionHeader title={title} extra="更多" onMore={onMore} />
      {loading ? (
        <div className="skel-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skel-poster" />
          ))}
        </div>
      ) : failed ? (
        <div className="legacy-note shelf-fail">内容加载失败，请稍后重试</div>
      ) : (
        <div className="xnm-grid">
          {rows.map((x) => (
            <Poster key={x.id} item={x} onClick={() => onOpen(x)} />
          ))}
        </div>
      )}
    </>
  );
}

export default function Browse({ genre, onOpen, onGenre }) {
  const home = genre === "首页";
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [order, setOrder] = useState("最新");
  const run = useRef(0);
  const tid = TID[genre];

  useEffect(() => {
    if (home || !tid) return;
    const id = ++run.current;
    setRows([]);
    setPage(1);
    setTotal(0);
    setLoading(true);
    setFailed(false);
    loadShelf(tid, 1, order)
      .then((r) => {
        if (id !== run.current) return;
        setRows((r.data || []).map(toCard));
        setTotal(Number(r.total) || 0);
      })
      .catch(() => id === run.current && setFailed(true))
      .finally(() => id === run.current && setLoading(false));
  }, [genre, order, tid, home]);

  async function more() {
    const id = run.current;
    const next = page + 1;
    setLoading(true);
    try {
      const r = await loadShelf(tid, next, order);
      if (id !== run.current) return;
      setRows((old) => [...old, ...(r.data || []).map(toCard)]);
      setPage(next);
    } catch {
      /* 保持当前列表 */
    } finally {
      if (id === run.current) setLoading(false);
    }
  }

  if (home) {
    return (
      <div className="page-pad" style={{ marginTop: 4 }}>
        <Shelf title="热门电影" tid={TID["电影"]} onOpen={onOpen} onMore={() => onGenre("电影")} />
        <Shelf title="热门电视剧" tid={TID["电视剧"]} onOpen={onOpen} onMore={() => onGenre("电视剧")} />
        <Shelf title="热门综艺" tid={TID["综艺"]} onOpen={onOpen} onMore={() => onGenre("综艺")} />
        <Shelf title="热门动漫" tid={TID["动漫"]} onOpen={onOpen} onMore={() => onGenre("动漫")} />
        <Shelf title="儿童" tid={TID["儿童"]} onOpen={onOpen} onMore={() => onGenre("儿童")} />
        <Shelf title="短剧" tid={TID["短剧"]} onOpen={onOpen} onMore={() => onGenre("短剧")} />
        <Shelf title="直播频道" tid={TID["直播"]} onOpen={onOpen} onMore={() => onGenre("直播")} />
      </div>
    );
  }

  return (
    <div className="page-pad">
      {tid === TID["直播"] ? null : (
        <div className="xnm-orders">
          {["最新", "最热", "好评"].map((o) => (
            <button
              key={o}
              type="button"
              className={"xnm-order" + (order === o ? " on" : "")}
              onClick={() => setOrder(o)}
            >
              {o}
            </button>
          ))}
        </div>
      )}
      {loading && !rows.length ? (
        <div className="skel-grid" style={{ marginTop: 12 }}>
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="skel-poster" />
          ))}
        </div>
      ) : failed ? (
        <div className="legacy-note shelf-fail">
          内容加载失败
          <button type="button" className="hot-chip" style={{ color: "#1faa4b", marginLeft: 10 }} onClick={() => setOrder((o) => o)}>
            重试
          </button>
        </div>
      ) : rows.length ? (
        <>
          <div className="xnm-grid wide" style={{ marginTop: tid === TID["直播"] ? 0 : 12 }}>
            {rows.map((x) => (
              <Poster key={x.id} item={x} onClick={() => onOpen(x)} sub={tid === TID["直播"] ? "直播" : ""} />
            ))}
          </div>
          {rows.length < total ? (
            <button
              type="button"
              className="hot-chip"
              style={{ margin: "16px auto 4px", padding: "9px 28px", color: "#1faa4b", display: "block" }}
              disabled={loading}
              onClick={more}
            >
              {loading ? "加载中…" : "加载更多"}
            </button>
          ) : null}
        </>
      ) : (
        <div className="legacy-note" style={{ textAlign: "center", marginTop: 12 }}>
          此分类暂无内容
        </div>
      )}
    </div>
  );
}
