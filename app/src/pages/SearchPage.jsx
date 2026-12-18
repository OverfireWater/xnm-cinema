import React, { useEffect, useRef, useState } from "react";
import { SearchOutlined, LeftOutlined, CloseCircleFilled } from "@ant-design/icons";
import { searchPage } from "../xnmCrypto";
import { ListCard, SkeletonList } from "../ui";

const HIST_KEY = "xnm.v1.searchHistory";
const HOT = [
  "仙逆",
  "斗罗大陆",
  "庆余年",
  "凡人修仙传",
  "完美世界",
  "吞噬星空",
  "遮天",
  "剑来",
  "云初令",
  "此刻的生活",
];

const readHist = () => {
  try {
    const v = JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
};

export const toSearchCard = (it) => ({
  id: "xnm:" + it.vod_id,
  vodId: it.vod_id,
  title: it.vod_name || "",
  art: it.vod_pic || "",
  remarks: it.vod_remarks || "",
  year: it.vod_year || "",
  area: it.vod_area || "",
  genre: it.vod_class || "",
  actor: it.vod_actor || "",
  lang: it.vod_lang || "",
  xnm: true,
});

export default function SearchPage({ initial = "", onBack, onOpen }) {
  const [text, setText] = useState(initial);
  const [term, setTerm] = useState(initial.trim());
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState("");
  const [hist, setHist] = useState(readHist);
  const input = useRef(null);
  const run = useRef(0);
  const termRef = useRef(term);
  termRef.current = term;

  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 320);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    const t = term.trim();
    if (!t) {
      setRows([]);
      setTotal(0);
      setErr("");
      setLoading(false);
      setMore(false);
      return;
    }
    load(t, 1);
  }, [term]);

  function remember(t) {
    const next = [t, ...readHist().filter((x) => x !== t)].slice(0, 12);
    localStorage.setItem(HIST_KEY, JSON.stringify(next));
    setHist(next);
  }

  async function load(t, p) {
    const id = ++run.current;
    if (p === 1) {
      setLoading(true);
      setRows([]);
      setTotal(0);
      setErr("");
    } else setMore(true);
    try {
      const r = await searchPage(t, p);
      if (id !== run.current) return;
      const items = (r.data || []).map(toSearchCard);
      setRows((old) => (p === 1 ? items : [...old, ...items]));
      setTotal(Number(r.total) || (p === 1 ? items.length : 0));
      setPage(p);
      if (p === 1 && items.length) remember(t);
      if (p === 1 && !items.length) setErr("");
    } catch (e) {
      if (id !== run.current) return;
      if (p === 1) setErr(e?.message || "搜索失败，请稍后重试");
    } finally {
      if (id === run.current) {
        setLoading(false);
        setMore(false);
      }
    }
  }

  const pick = (word) => {
    setText(word);
    setTerm(word.trim());
  };

  return (
    <div className="page-pad">
      <div className="search-top">
        <button
          className="xnm-iconbtn"
          type="button"
          onClick={onBack}
          aria-label="返回"
        >
          <LeftOutlined />
        </button>
        <div className="search-field">
          <SearchOutlined style={{ color: "#9aa0a6" }} />
          <input
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="请输入关键字"
            enterKeyHint="search"
            onKeyDown={(e) => {
              if (e.key === "Enter") setTerm(text.trim());
            }}
          />
          {text ? (
            <button
              type="button"
              aria-label="清空"
              onClick={() => {
                setText("");
                setTerm("");
              }}
              style={{ border: 0, background: "none", color: "#c2c6c9", padding: 0, cursor: "pointer" }}
            >
              <CloseCircleFilled />
            </button>
          ) : null}
        </div>
        <button className="search-cancel" type="button" onClick={() => setTerm(text.trim())}>
          搜索
        </button>
      </div>

      {!term ? (
        <>
          {hist.length ? (
            <div className="hot-block">
              <h4>
                搜索历史
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem(HIST_KEY);
                    setHist([]);
                  }}
                  style={{ border: 0, background: "none", color: "#b0b5b9", fontSize: 12, cursor: "pointer" }}
                >
                  清空
                </button>
              </h4>
              <div className="hot-chips">
                {hist.map((w) => (
                  <button key={w} type="button" className="hot-chip history" onClick={() => pick(w)}>
                    {w}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="hot-block">
            <h4>热门搜索</h4>
            <div className="hot-chips">
              {HOT.map((w) => (
                <button key={w} type="button" className="hot-chip" onClick={() => pick(w)}>
                  {w}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="search-status">
            <span>
              {loading
                ? "正在搜索原版片库…"
                : err
                  ? "搜索异常"
                  : rows.length
                    ? `共 ${total || rows.length} 条结果`
                    : "没有找到相关影片"}
            </span>
            {loading ? <span className="spinner" /> : null}
          </div>

          {loading && !rows.length ? <SkeletonList rows={6} /> : null}

          {err && !loading ? (
            <div className="legacy-note" style={{ textAlign: "center" }}>
              <div style={{ marginBottom: 10 }}>{err}</div>
              <button
                type="button"
                className="hot-chip"
                onClick={() => load(term, 1)}
                style={{ color: "#1faa4b" }}
              >
                重新搜索
              </button>
            </div>
          ) : null}

          {!loading && !err && !rows.length ? (
            <div className="legacy-note" style={{ textAlign: "center", marginTop: 8 }}>
              换个片名或关键字试试，例如「仙逆」「庆余年」。
            </div>
          ) : null}

          {rows.length ? (
            <div className="xnm-list">
              {rows.map((it) => (
                <ListCard
                  key={it.id}
                  item={it}
                  badge={it.remarks}
                  meta={[it.year, it.area, it.genre].filter(Boolean).join(" / ")}
                  tags={String(it.actor || "")
                    .split(/[,，/]/)
                    .map((s) => s.trim())
                    .filter(Boolean)}
                  onClick={() => onOpen(it)}
                />
              ))}
              {rows.length < total ? (
                <button
                  type="button"
                  className="hot-chip"
                  style={{ margin: "8px auto 4px", padding: "9px 26px", color: "#1faa4b" }}
                  disabled={more}
                  onClick={() => load(term, page + 1)}
                >
                  {more ? "加载中…" : "加载更多"}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
