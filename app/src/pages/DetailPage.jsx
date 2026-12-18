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
  SendOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import { Modal, App } from "antd";
import { pic } from "../ui";
import { clock } from "../library";

const talkKey = (id) => `xnm.v1.talk.${id}`;

export default function DetailPage({
  card,
  view,
  loading,
  error,
  onBack,
  onRetry,
  onPlay,
  line,
  onLine,
  liked,
  onFav,
  record,
}) {
  const { message } = App.useApp();
  const [tab, setTab] = useState("video");
  const [danmu, setDanmu] = useState(() => localStorage.getItem("xnm.v1.danmu") !== "off");
  const [linesOpen, setLinesOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const [talk, setTalk] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(talkKey(card?.id)) || "[]");
    } catch {
      return [];
    }
  });
  const [draft, setDraft] = useState("");

  useEffect(() => {
    setTab("video");
    setIntroOpen(false);
    try {
      setTalk(JSON.parse(localStorage.getItem(talkKey(card?.id)) || "[]"));
    } catch {
      setTalk([]);
    }
  }, [card?.id]);

  useEffect(() => {
    localStorage.setItem("xnm.v1.danmu", danmu ? "on" : "off");
  }, [danmu]);

  const episodes = view?.lines?.[line]?.episodes || [];
  const current = Math.max(
    0,
    Math.min(record?.index ?? 0, Math.max(0, episodes.length - 1)),
  );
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

  function submitTalk() {
    const t = draft.trim();
    if (!t) return;
    const next = [{ id: Date.now(), text: t, at: Date.now() }, ...talk].slice(0, 50);
    setTalk(next);
    localStorage.setItem(talkKey(card?.id), JSON.stringify(next));
    setDraft("");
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
          正在拉取原版详情…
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
    (v.remarks ? (Number(v.remarks) > 1 ? `更新至${v.remarks}集` : "已完结") : "已完结");

  return (
    <div className="page-pad">
      <div className="detail-media">
        <button className="detail-back" onClick={onBack} type="button" aria-label="返回">
          <LeftOutlined />
        </button>
        {art ? <img alt="" src={art} /> : null}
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
            {v.comments ? <span className="cnt">{v.comments}</span> : null}
          </button>
        </div>
        <button
          type="button"
          className={"danmu-pill" + (danmu ? "" : " off")}
          onClick={() => setDanmu((d) => !d)}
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
              上次看到 {episodes[watched.index]?.name || `第${watched.index + 1}集`} ·{" "}
              {clock(watched.time)}
            </div>
          ) : (
            <div className="detail-hint">
              {Object.keys(v.lines || {}).length > 1
                ? "想看更多点击换源试试吧"
                : v.content
                  ? v.content.slice(0, 40)
                  : "原版线路已就绪，点击播放"}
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

          <div className="section-line">
            <h3>选集</h3>
            <span className="muted">
              {status}
              {episodes.length ? ` · 共${episodes.length}集` : ""}
              <RightOutlined style={{ fontSize: 10 }} />
            </span>
          </div>
          <div className="ep-grid">
            {episodes.map((e, i) => (
              <button
                key={i}
                type="button"
                className={"ep" + (i === current && watched ? " on" : "")}
                onClick={() => onPlay(i)}
                title={e.name}
              >
                {e.name}
              </button>
            ))}
            {!episodes.length ? (
              <div style={{ gridColumn: "1 / -1", color: "#9aa0a6", fontSize: 13 }}>
                该线路暂无剧集，试试换源
              </div>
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
                  展开全部
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : (
        <div className="detail-block">
          <div className="section-line" style={{ marginTop: 0 }}>
            <h3>讨论</h3>
            <span className="muted">{v.comments ? `${v.comments} 条原版评论` : "本地讨论"}</span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="说说你的看法…"
              maxLength={200}
              style={{
                flex: 1,
                height: 38,
                borderRadius: 19,
                border: 0,
                background: "#f2f3f4",
                padding: "0 14px",
                outline: 0,
                fontSize: 14,
              }}
              onKeyDown={(e) => e.key === "Enter" && submitTalk()}
            />
            <button
              type="button"
              className="hot-chip"
              style={{ color: "#1faa4b", display: "inline-flex", alignItems: "center", gap: 4 }}
              onClick={submitTalk}
            >
              <SendOutlined /> 发送
            </button>
          </div>
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            {talk.map((t) => (
              <div key={t.id} style={{ background: "#f7f8f8", borderRadius: 8, padding: "10px 12px" }}>
                <div style={{ fontSize: 14, color: "#2c3033" }}>{t.text}</div>
                <div style={{ fontSize: 11, color: "#a6abb0", marginTop: 4 }}>
                  本地用户 · {new Date(t.at).toLocaleString()}
                </div>
              </div>
            ))}
            {!talk.length ? (
              <div style={{ color: "#9aa0a6", fontSize: 13, padding: "10px 0" }}>
                还没有讨论，来发第一条。
              </div>
            ) : null}
          </div>
        </div>
      )}

      <Modal
        open={linesOpen}
        onCancel={() => setLinesOpen(false)}
        footer={null}
        title="选择播放源"
      >
        <div className="xnm-list">
          {Object.entries(v.lines || {}).map(([name, l]) => (
            <button
              key={name}
              type="button"
              className="listcard"
              style={{ alignItems: "center", padding: "12px 14px" }}
              onClick={() => {
                onLine(name);
                setLinesOpen(false);
              }}
            >
              <div style={{ flex: 1 }}>
                <div className="listcard-title" style={{ fontSize: 15 }}>
                  {name}
                </div>
                <div className="listcard-meta">
                  {l.episodes?.length || 0} 集
                  {l.secret ? " · 加密源" : " · 直连"}
                  {l.episodes?.[0]?.url && /^https?:/.test(l.episodes[0].url)
                    ? " · 可直连"
                    : ""}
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
      </Modal>
    </div>
  );
}
