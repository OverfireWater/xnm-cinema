import React, { useEffect, useMemo, useState } from "react";
import {
  RetweetOutlined,
  DownloadOutlined,
  StarOutlined,
  StarFilled,
  ShareAltOutlined,
  PlayCircleFilled,
  RightOutlined,
  LeftOutlined,
  SyncOutlined,
  DownOutlined,
  UpOutlined,
} from "@ant-design/icons";
import { App } from "antd";
import { pic } from "../ui";
import { clock } from "../library";
import Comments from "../Comments";

export default function DetailPage({
  card,
  view,
  loading,
  error,
  onBack,
  onRetry,
  onPlay,
  onStop,
  line,
  onLine,
  liked,
  onFav,
  record,
  playing,
  player,
  resolving,
}) {
  const { message } = App.useApp();
  const [tab, setTab] = useState("video");
  const [danmu, setDanmu] = useState(() => localStorage.getItem("xnm.v1.danmu") !== "off");
  const [linesOpen, setLinesOpen] = useState(false);
  const [epsOpen, setEpsOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const [full, setFull] = useState(false);

  useEffect(() => {
    setTab("video");
    setIntroOpen(false);
    setEpsOpen(false);
  }, [card?.id]);

  useEffect(() => {
    localStorage.setItem("xnm.v1.danmu", danmu ? "on" : "off");
  }, [danmu]);

  const episodes = view?.lines?.[line]?.episodes || [];
  const current = Math.max(0, Math.min(record?.index ?? 0, Math.max(0, episodes.length - 1)));
  const watched = useMemo(() => {
    if (!record) return null;
    const time = record.positions?.[record.index] ?? record.time ?? 0;
    return time > 3 ? { index: record.index, time } : null;
  }, [record]);

  async function share() {
    const url = location.origin + "/?id=" + (card?.vodId || "");
    const text = `《${view?.title || card?.title}》` + (url ? " " + url : "");
    try {
      if (navigator.share) await navigator.share({ title: view?.title, text, url });
      else {
        await navigator.clipboard.writeText(text);
        message.success("链接已复制");
      }
    } catch {}
  }

  if (loading && !view) {
    return (
      <div className="page-pad">
        <button className="xnm-iconbtn" onClick={onBack} style={{ margin: 10 }}>
          <LeftOutlined />
        </button>
        <div style={{ padding: "0 16px" }}>
          <div className="skel-line" style={{ height: 200, borderRadius: 10 }} />
          <div className="skel-line w60" style={{ marginTop: 18, height: 22 }} />
          <div className="skel-line w90" style={{ marginTop: 14 }} />
          <div className="skel-line" style={{ marginTop: 10 }} />
        </div>
        <div style={{ textAlign: "center", color: "#9aa0a6", fontSize: 13, marginTop: 22 }}>
          正在加载详情…
        </div>
      </div>
    );
  }

  if (error && !view) {
    return (
      <div className="page-pad">
        <button className="xnm-iconbtn" onClick={onBack} style={{ margin: 10 }}>
          <LeftOutlined />
        </button>
        <div className="legacy-note" style={{ margin: 16, textAlign: "center" }}>
          <div style={{ marginBottom: 12 }}>{error}</div>
          <button className="hot-chip" type="button" onClick={onRetry} style={{ color: "#1faa4b" }}>
            <SyncOutlined /> 重新加载
          </button>
        </div>
      </div>
    );
  }

  const v = view || {};
  const art = pic(v.art || card?.art);
  const type = v.type || v.genre || card?.genre || "";
  const status =
    v.status ||
    (v.remarks
      ? /更新|全|完结/.test(String(v.remarks))
        ? v.remarks
        : Number(v.remarks) > 1
          ? `更新至${v.remarks}集`
          : "已完结"
      : "已完结");
  const currentIndex = player?.index ?? (watched ? watched.index : current);

  return (
    <div className="page-pad detail-page">
      {/* 顶部视频区：内嵌播放 */}
      <div className="detail-media">
        {resolving ? (
          <div className="detail-resolving">
            <span className="spinner" />
            <div>正在解析 {resolving}…</div>
          </div>
        ) : null}
        {playing && player ? (
          player
        ) : (
          <>
            {art ? <img alt="" src={art} /> : null}
            <button className="detail-back" onClick={onBack} type="button" aria-label="返回">
              <LeftOutlined />
            </button>
            <button
              className="detail-play"
              type="button"
              aria-label="播放"
              onClick={() => onPlay(watched ? watched.index : current)}
            >
              <span>
                <PlayCircleFilled />
              </span>
            </button>
          </>
        )}
      </div>

      <div className="detail-tabs">
        <div className="tabs">
          <button
            type="button"
            className={"detail-tab" + (tab === "video" ? " on" : "")}
            onClick={() => setTab("video")}
          >
            视频
          </button>
          <button
            type="button"
            className={"detail-tab" + (tab === "talk" ? " on" : "")}
            onClick={() => setTab("talk")}
          >
            讨论
            {Number(v.comments) ? <span className="cnt">{v.comments}</span> : null}
          </button>
        </div>
        <button
          type="button"
          className={"danmu-pill" + (danmu ? "" : " off")}
          onClick={() => {
            setDanmu((d) => !d);
            message.info(danmu ? "弹幕已关闭" : "弹幕已开启");
          }}
        >
          点我发弹幕<b>弹</b>
        </button>
      </div>

      {tab === "video" ? (
        <div className="detail-block">
          <div className="detail-titlebar">
            <h1 className="detail-title" title={v.title || card?.title}>
              {v.title || card?.title}
            </h1>
            <button
              type="button"
              className="detail-intro-link"
              onClick={() => setIntroOpen((x) => !x)}
            >
              简介 <RightOutlined style={{ fontSize: 10 }} />
            </button>
          </div>
          {watched ? (
            <div className="detail-hint">
              上次看到 {episodes[watched.index]?.name || `第${watched.index + 1}集`} · {clock(watched.time)}
            </div>
          ) : (
            <div className="detail-hint">
              {Object.keys(v.lines || {}).length > 1
                ? "想看更多点击换源试试吧"
                : v.content
                  ? v.content.slice(0, 40)
                  : "点击播放"}
            </div>
          )}

          <div className="detail-actions">
            <button
              type="button"
              className="detail-action"
              onClick={() => setLinesOpen(true)}
              disabled={!Object.keys(v.lines || {}).length}
            >
              <RetweetOutlined />
              换源
            </button>
            <button type="button" className="detail-action" onClick={() => onPlay(current)}>
              <DownloadOutlined />
              下载
            </button>
            <button
              type="button"
              className={"detail-action" + (liked ? " on" : "")}
              onClick={onFav}
            >
              {liked ? <StarFilled /> : <StarOutlined />}
              收藏
            </button>
            <button type="button" className="detail-action" onClick={share}>
              <ShareAltOutlined />
              分享
            </button>
          </div>

          {/* 选集：只露出 3 个，点标题弹出完整面板（与原版一致） */}
          <div className="section-line">
            <button type="button" className="eps-title" onClick={() => episodes.length && setEpsOpen(true)}>
              <h3>选集</h3>
            </button>
            <button type="button" className="eps-more" onClick={() => episodes.length && setEpsOpen(true)}>
              <span className="muted">
                {status}
                {episodes.length ? ` · 共${episodes.length}集` : ""}
                <RightOutlined style={{ fontSize: 10 }} />
              </span>
            </button>
          </div>
          <div className="ep-row">
            {episodes.slice(0, 3).map((e, i) => (
              <button
                key={i}
                type="button"
                className={"ep" + (i === currentIndex ? " on" : "")}
                onClick={() => onPlay(i)}
                title={e.name}
              >
                {e.name}
              </button>
            ))}
            {!episodes.length ? (
              <div style={{ color: "#9aa0a6", fontSize: 13 }}>该线路暂无剧集，试试换源</div>
            ) : null}
          </div>

          <div className="intro-split">« 详情介绍 »</div>

          <div className="info-title">作品信息</div>
          <div className="info-grid">
            <div>
              <b>年代：</b>
              {v.year || card?.year || "—"}
            </div>
            <div>
              <b>地区：</b>
              {v.area || card?.area || "—"}
            </div>
            <div>
              <b>类型：</b>
              {type || "—"}
            </div>
            <div>
              <b>语言：</b>
              {v.lang || card?.lang || "—"}
            </div>
          </div>

          <div className="info-title">演职人员</div>
          <div className="info-grid" style={{ gridTemplateColumns: "1fr" }}>
            {v.director ? (
              <div>
                <b>导演：</b>
                {v.director}
              </div>
            ) : null}
            {v.actor ? (
              <div>
                <b>演员：</b>
                {v.actor}
              </div>
            ) : null}
            {!v.director && !v.actor ? <div>暂无演职人员信息</div> : null}
          </div>

          {v.content ? (
            <>
              <div className="info-title">剧情简介</div>
              <div
                className="detail-desc"
                style={
                  introOpen
                    ? undefined
                    : {
                        display: "-webkit-box",
                        WebkitLineClamp: 4,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }
                }
              >
                {v.content}
              </div>
              {!introOpen ? (
                <button
                  type="button"
                  className="detail-intro-link"
                  style={{ marginTop: 6, color: "#1faa4b" }}
                  onClick={() => setIntroOpen(true)}
                >
                  展开全部 <DownOutlined style={{ fontSize: 10 }} />
                </button>
              ) : (
                <button
                  type="button"
                  className="detail-intro-link"
                  style={{ marginTop: 6, color: "#1faa4b" }}
                  onClick={() => setIntroOpen(false)}
                >
                  收起 <UpOutlined style={{ fontSize: 10 }} />
                </button>
              )}
            </>
          ) : null}
        </div>
      ) : (
        <div className="detail-block">
          <Comments vid={card?.vodId} count={v.comments} />
        </div>
      )}

      {/* 换源面板 */}
      <div className={"xnm-sheet" + (linesOpen ? " open" : "")} onClick={() => setLinesOpen(false)}>
        <div className="xnm-sheet-panel" onClick={(e) => e.stopPropagation()}>
          <div className="xnm-sheet-head">
            <span>选择播放源</span>
            <button type="button" className="xnm-iconbtn" onClick={() => setLinesOpen(false)} aria-label="关闭">
              ×
            </button>
          </div>
          <div className="xnm-list">
            {Object.entries(v.lines || {}).map(([name, l]) => (
              <button
                key={name}
                type="button"
                className={"listcard" + (name === line ? " on" : "")}
                style={{ alignItems: "center", padding: "12px 14px" }}
                onClick={() => {
                  setLinesOpen(false);
                  onLine(name);
                }}
              >
                <div style={{ flex: 1 }}>
                  <div className="listcard-title" style={{ fontSize: 15 }}>
                    {name}
                  </div>
                  <div className="listcard-meta">
                    {l.episodes?.length || 0} 集
                    {l.secret ? " · 加密源" : " · 直连"}
                  </div>
                </div>
                {name === line ? (
                  <span className="chip" style={{ background: "#eaf9e6", color: "#1faa4b" }}>
                    当前
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 选集面板：点击弹出 */}
      <div className={"xnm-sheet" + (epsOpen ? " open" : "")} onClick={() => setEpsOpen(false)}>
        <div className="xnm-sheet-panel eps" onClick={(e) => e.stopPropagation()}>
          <div className="xnm-sheet-head">
            <span>
              选集 <small>{status}</small>
            </span>
            <button type="button" className="xnm-iconbtn" onClick={() => setEpsOpen(false)} aria-label="关闭">
              ×
            </button>
          </div>
          <div className="ep-grid full">
            {episodes.map((e, i) => (
              <button
                key={i}
                type="button"
                className={"ep" + (i === currentIndex ? " on" : "")}
                onClick={() => {
                  setEpsOpen(false);
                  onPlay(i);
                }}
                title={e.name}
              >
                {e.name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
