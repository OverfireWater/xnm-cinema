import React from "react";
import { DeleteOutlined, PlayCircleFilled, LeftOutlined } from "@ant-design/icons";
import { pic } from "../ui";
import { clock } from "../library";

function dayLabel(ts) {
  const d = new Date(ts);
  const now = new Date();
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86400000;
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (t === at) return "今天";
  if (t === at - day) return "昨天";
  if (t > at - day * 7) return "本周";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

function timeLabel(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default function HistoryPage({ rows, onOpen, onDelete, onClear, onBack }) {
  const groups = [];
  for (const r of rows) {
    const label = dayLabel(r.date || Date.now());
    let g = groups.find((x) => x.label === label);
    if (!g) groups.push((g = { label, rows: [] }));
    g.rows.push(r);
  }
  return (
    <div className="page-pad" style={{ margin: "-10px -14px 0", padding: "0 0 10px" }}>
      <div className="search-top" style={{ position: "sticky" }}>
        <button className="xnm-iconbtn" type="button" onClick={onBack} aria-label="返回">
          <LeftOutlined />
        </button>
        <div style={{ flex: 1, fontSize: 17, fontWeight: 600 }}>观看历史</div>
        {rows.length ? (
          <button
            type="button"
            className="search-cancel"
            style={{ color: "#9aa0a6", fontSize: 13 }}
            onClick={onClear}
          >
            清空
          </button>
        ) : null}
      </div>

      <div style={{ padding: "0 12px" }}>
        {!rows.length ? (
          <div className="legacy-note" style={{ marginTop: 16, textAlign: "center" }}>
            还没有观看记录，播放后会在这里保留集数和观看时间点。
          </div>
        ) : null}

        {groups.map((g) => (
          <div className="hist-group" key={g.label}>
            <h4>{g.label}</h4>
            {g.rows.map((r) => {
              const art = pic(r.art);
              const pct = r.duration > 0 ? Math.min(100, (r.time / r.duration) * 100) : 0;
              return (
                <div className="hist-row" key={r.id}>
                  <div className="hist-pic">
                    {art ? <img alt="" loading="lazy" src={art} /> : null}
                    <button
                      type="button"
                      className="resume"
                      aria-label="继续观看"
                      onClick={() => onOpen(r)}
                    >
                      <PlayCircleFilled />
                    </button>
                  </div>
                  <button
                    type="button"
                    className="hist-body"
                    style={{ border: 0, background: "none", textAlign: "left", cursor: "pointer" }}
                    onClick={() => onOpen(r)}
                  >
                    <span className="hist-title">{r.title}</span>
                    <span className="hist-meta">
                      {r.episodeName ? `看到 ${r.episodeName}` : "已开始观看"}
                      {r.time ? ` · ${clock(r.time)}` : ""}
                      {r.duration ? ` / ${clock(r.duration)}` : ""}
                    </span>
                    <span style={{ display: "block" }} className="bar">
                      <i style={{ width: `${pct || 3}%` }} />
                    </span>
                    <span className="hist-time">
                      {timeLabel(r.date || Date.now())}
                      {r.lineName ? ` · ${r.lineName}` : ""}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="hist-del"
                    aria-label="删除记录"
                    onClick={() => onDelete(r.id)}
                  >
                    <DeleteOutlined />
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
