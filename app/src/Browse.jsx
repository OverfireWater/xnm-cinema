import React, { useMemo, useState } from "react";
import { Poster, SectionHeader } from "./ui";
import { searchPrograms } from "./search";

export const GENRES = [
  "首页",
  "电影",
  "直播",
  "连续剧",
  "综艺",
  "动漫",
  "儿童",
  "纪录片",
  "站内播放",
];

const SHELVES = ["连续剧", "站内播放", "电影", "综艺", "动漫", "儿童", "纪录片", "直播"];

const shelfTitle = (g) =>
  g === "站内播放"
    ? "站内可播"
    : g === "连续剧"
      ? "热门连续剧"
      : g === "直播"
        ? "直播频道"
        : "热门" + g;

export default function Browse({ all, genre, onOpen, onGenre, onAdd }) {
  const [limit, setLimit] = useState(30);
  const home = genre === "全部" || genre === "首页";
  const matches = useMemo(() => {
    if (home) return [];
    const rows = all.filter((x) =>
      genre === "站内播放" ? !x.link : genre === "直播" ? x.live : x.genre === genre,
    );
    return searchPrograms(rows, "");
  }, [all, genre, home]);

  if (home) {
    return (
      <div className="page-pad" style={{ marginTop: 4 }}>
        <button className="banner" type="button" onClick={() => onGenre("站内播放")}>
          <div>
            <h2>用户使用手册</h2>
            <div className="en">User Manual</div>
            <div className="btn">立即查看 →</div>
          </div>
          <div className="fruit">🍋</div>
          <div className="sub">可以帮您解决大部分问题</div>
        </button>

        {SHELVES.map((g) => {
          const rows = all.filter((x) =>
            g === "站内播放" ? !x.link : g === "直播" ? x.live : x.genre === g,
          );
          if (!rows.length) return null;
          return (
            <React.Fragment key={g}>
              <SectionHeader
                title={shelfTitle(g)}
                extra={g === "直播" ? `${rows.length} 个频道` : `${rows.length} 部`}
                onMore={() => onGenre(g)}
              />
              <div className="xnm-grid">
                {rows.slice(0, 6).map((x) => (
                  <Poster
                    key={x.id}
                    item={x}
                    onClick={() => onOpen(x)}
                    sub={x.live ? "直播中" : ""}
                  />
                ))}
              </div>
            </React.Fragment>
          );
        })}

        <SectionHeader title="我的片库" extra="添加影片" onMore={() => onAdd(true)} />
        <div className="legacy-note">
          片库、订阅和本地视频仍可通过右上角「添加」导入；原版片库在搜索里直接可搜。
        </div>
      </div>
    );
  }

  return (
    <div className="page-pad">
      <SectionHeader
        title={genre === "站内播放" ? "站内可播" : genre}
        extra={`${matches.length} 部`}
      />
      {matches.length ? (
        <>
          <div className="xnm-grid wide">
            {matches.slice(0, limit).map((x) => (
              <Poster key={x.id} item={x} onClick={() => onOpen(x)} />
            ))}
          </div>
          {matches.length > limit ? (
            <button
              type="button"
              className="hot-chip"
              style={{ margin: "16px auto 4px", padding: "9px 28px", color: "#1faa4b", display: "block" }}
              onClick={() => setLimit((n) => n + 30)}
            >
              加载更多
            </button>
          ) : null}
        </>
      ) : (
        <div className="legacy-note" style={{ textAlign: "center" }}>
          此分类暂无内容，试试搜索片名或添加片单。
        </div>
      )}
    </div>
  );
}
