import React from "react";
import { ListCard } from "../ui";

const PERIODS = ["本周热播", "本月热播", "总排行"];

export default function RankingPage({ period, onPeriod, rows, onOpen, fallback = false }) {
  return (
    <div className="page-pad">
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
        <div className="legacy-note" style={{ textAlign: "center" }}>
          当前时段还没有播放记录，播放影片后即可生成排行。
        </div>
      ) : (
        <div className="xnm-list">
          {rows.map((x, i) => (
            <div key={x.id} style={{ position: "relative" }}>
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
              <span
                style={{
                  position: "absolute",
                  left: -2,
                  top: -6,
                  fontSize: 12,
                  fontWeight: 800,
                  color: i < 3 ? "#ff7a1a" : "#b9bec3",
                  fontStyle: "italic",
                  textShadow: "0 1px 2px #fff",
                }}
              >
                {i + 1}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
