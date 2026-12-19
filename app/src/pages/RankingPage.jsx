import React from "react";
import { ListCard } from "../ui";

const PERIODS = ["本周热播", "本月热播", "总排行"];

export default function RankingPage({ period, onPeriod, rows, onOpen, onHome, fallback = false }) {
  return (
    <div className="page-pad ranking-page">
      <h1 className="sr-only">排行榜</h1>
      <div
        style={{
          display: "flex",
          gap: 26,
          padding: "6px 2px 14px",
          alignItems: "baseline",
        }}
      >
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            className={"detail-tab" + (p === period ? " on" : "")}
            onClick={() => onPeriod(p)}
          >
            {p}
          </button>
        ))}
      </div>

      {fallback ? (
        <div className="legacy-note" style={{ textAlign: "center", marginBottom: 10 }}>
          当前时段还没有播放记录，以下是推荐热播；播放影片后会生成本机排行。
        </div>
      ) : null}
      {!rows.length ? (
        <div className="legacy-note empty-cta">
          <div>当前时段还没有播放记录，播放影片后即可生成排行。</div>
          {onHome ? (
            <button type="button" className="hot-chip" onClick={onHome}>
              去首页看看
            </button>
          ) : null}
        </div>
      ) : (
        <div className="xnm-list media-cards">
          {rows.map((x, i) => (
            <div className="rank-entry" key={x.id}>
              <ListCard
                item={x}
                badge={x.remarks || x.status}
                meta={[x.year, x.area, x.genre].filter(Boolean).join(" / ")}
                desc={x.desc}
                tags={String(x.actor || "")
                  .split(/[,，/]/)
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .slice(0, 4)}
                onClick={() => onOpen(x)}
              />
              <span className={"rank-index" + (i < 3 ? " top" : "")}>
                {i + 1}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
