import React, { useEffect, useRef, useState } from "react";
import { Poster, SectionHeader, SkeletonList } from "./ui";
import { videoList } from "./xnmCrypto";

export const GENRES = ["首页", "电影", "电视剧", "综艺", "动漫", "儿童", "短剧"];

/* 原版分类 tid：20 电视剧 / 21 电影 / 22 综艺 / 23 动漫 / 24 儿童 / 26 短剧 */
export const TID = { 电视剧: 20, 电影: 21, 综艺: 22, 动漫: 23, 儿童: 24, 短剧: 26 };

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
  return memo(`${tid}:${page}:${order}`, async () => {
    const result = await videoList(tid, page, order);
    if (page !== 1 || result.data?.length) return result;
    // Empty first pages can be transient. Never cache them for the whole session.
    const retry = await videoList(tid, page, order);
    if (!retry.data?.length) throw new Error("暂无分类数据");
    return retry;
  });
}

function Shelf({ title, tid, onMore, onOpen, limit }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailed(false);
    loadShelf(tid)
      .then((r) => {
        if (!alive) return;
        setRows((r.data || []).map(toCard));
      })
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [tid, tick]);
  return (
    <>
      <SectionHeader title={title} extra="更多" onMore={onMore} />
      {loading ? (
        <div className="skel-grid">
          {Array.from({ length: limit }).map((_, i) => (
            <div key={i} className="skel-poster" />
          ))}
        </div>
      ) : failed ? (
        <div className="legacy-note shelf-fail">
          内容加载失败，请稍后重试
          <button
            type="button"
            className="hot-chip"
            style={{ color: "#177a37", marginLeft: 10 }}
            onClick={() => setTick((t) => t + 1)}
          >
            重试
          </button>
        </div>
      ) : (
        <div className="xnm-grid">
          {rows.slice(0, limit).map((x) => (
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
  const [retry, setRetry] = useState(0);
  const run = useRef(0);
  const tid = TID[genre];
  const shelves = useRef(null);
  const [limit, setLimit] = useState(6);

  // Linux 窗口常为 4–5 列，桌面下每个货架只显示完整的一行。手机保留六张。
  useEffect(() => {
    if (!home || !window.ResizeObserver) return;
    const observer = new ResizeObserver(([entry]) => {
      const style = getComputedStyle(entry.target);
      const minWidth = parseFloat(style.getPropertyValue("--poster-min"));
      const gap = parseFloat(style.getPropertyValue("--poster-gap"));
      const columns = Math.floor((entry.contentRect.width + gap) / (minWidth + gap));
      const compact = import.meta.env.VITE_QINGJU_DEB_VERSION && columns > 0;
      setLimit(compact || columns > 6 ? columns : 6);
    });
    observer.observe(shelves.current);
    return () => observer.disconnect();
  }, [home]);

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
  }, [genre, order, tid, home, retry]);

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
      <div ref={shelves} className="page-pad" style={{ marginTop: 4 }}>
        <h1 className="sr-only">青橘放映室首页</h1>
        <Shelf limit={limit} title="热门电影" tid={TID["电影"]} onOpen={onOpen} onMore={() => onGenre("电影")} />
        <Shelf limit={limit} title="热门电视剧" tid={TID["电视剧"]} onOpen={onOpen} onMore={() => onGenre("电视剧")} />
        <Shelf limit={limit} title="热门综艺" tid={TID["综艺"]} onOpen={onOpen} onMore={() => onGenre("综艺")} />
        <Shelf limit={limit} title="热门动漫" tid={TID["动漫"]} onOpen={onOpen} onMore={() => onGenre("动漫")} />
        <Shelf limit={limit} title="儿童" tid={TID["儿童"]} onOpen={onOpen} onMore={() => onGenre("儿童")} />
        <Shelf limit={limit} title="短剧" tid={TID["短剧"]} onOpen={onOpen} onMore={() => onGenre("短剧")} />
      </div>
    );
  }

  return (
    <div className="page-pad">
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
      {loading && !rows.length ? (
        <div className="skel-grid" style={{ marginTop: 12 }}>
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="skel-poster" />
          ))}
        </div>
      ) : failed ? (
        <div className="legacy-note shelf-fail">
          内容加载失败
          <button type="button" className="hot-chip" style={{ color: "#1faa4b", marginLeft: 10 }} onClick={() => setRetry((n) => n + 1)}>
            重试
          </button>
        </div>
      ) : rows.length ? (
        <>
          <div className="xnm-grid wide" style={{ marginTop: 12 }}>
            {rows.map((x) => (
              <Poster key={x.id} item={x} onClick={() => onOpen(x)} />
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
