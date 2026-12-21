import React, { useEffect, useMemo, useState } from "react";
import {
  RetweetOutlined,
  StarOutlined,
  StarFilled,
  ShareAltOutlined,
  PlayCircleFilled,
  PlayCircleOutlined,
  RightOutlined,
  SyncOutlined,
  DownOutlined,
  UpOutlined,
} from "@ant-design/icons";
import { App } from "antd";
import { pic } from "../ui";
import { clock } from "../library";
import Comments from "../Comments";
import EpisodeOrder, { episodeIndices, useEpisodeOrder } from "../EpisodeOrder";

/* PC 端断点：>=1024px 使用PC详情排版，移动端保持原布局 */
function usePc() {
  const [pc, setPc] = React.useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches,
  );
  React.useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    // A fullscreen resize may cross the desktop breakpoint. Replacing the
    // media subtree would remove the fullscreen element and stop playback.
    const on = (e) => {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) setPc(e.matches);
    };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return pc;
}

const PC_PAGE = 50;

export default function DetailPage({
  card,
  view,
  loading,
  error,
  onRetry,
  onPlay,
  onStop,
  line,
  onLine,
  liked,
  onFav,
  record,
  playing,
  playingIndex,
  player,
  resolving,
}) {
  const { message } = App.useApp();
  const [tab, setTab] = useState("video");
  const [danmu, setDanmu] = useState(() => localStorage.getItem("xnm.v1.danmu") !== "off");
  const [linesOpen, setLinesOpen] = useState(false);
  const [epsOpen, setEpsOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const lineGrid = React.useRef(null);
  const [columns, setColumns] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const extraLines = React.useRef(null);
  function toggleLines(open) {
    setClosing(!open);
    setExpanded(open);
  }
  // 收起时保留额外线路到过渡结束。禁用动画或中途重新展开时不依赖定时器。
  React.useLayoutEffect(() => {
    if (!closing) return;
    const animations = extraLines.current?.getAnimations?.() || [];
    if (!animations.length) {
      setClosing(false);
      return;
    }
    let cancelled = false;
    Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
      if (!cancelled) setClosing(false);
    });
    return () => { cancelled = true; };
  }, [closing]);
  const [pcTab, setPcTab] = useState("eps");
  const [epPage, setEpPage] = useState(1);
  const pc = usePc();
  React.useLayoutEffect(() => {
    const grid = lineGrid.current;
    if (!grid) return;
    const measure = () => setColumns(getComputedStyle(grid).gridTemplateColumns.split(" ").length);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [pc, view]);
  useEffect(() => setExpanded(false), [card?.id, pc]);
  useEffect(() => {
    setTab("video");
    setIntroOpen(false);
    setEpsOpen(false);
    setPcTab("eps");
    setEpPage(1);
  }, [card?.id, line]);

  useEffect(() => {
    localStorage.setItem("xnm.v1.danmu", danmu ? "on" : "off");
  }, [danmu]);

  const episodes = view?.lines?.[line]?.episodes || [];
  const epPages = Math.max(1, Math.ceil(episodes.length / PC_PAGE));
  const pageSafe = Math.min(epPage, epPages);
  const order = useEpisodeOrder();
  const ordered = episodeIndices(episodes, order);
  const pageEpisodes = ordered.slice((pageSafe - 1) * PC_PAGE, pageSafe * PC_PAGE);
  React.useLayoutEffect(() => setEpPage(1), [order]);
  useEffect(() => {
    if (!playing) return;
    const position = order === "desc" ? episodes.length - 1 - playingIndex : playingIndex;
    setEpPage(1 + Math.floor(Math.max(0, position) / PC_PAGE));
    // 翻页只跟随实际换集或换源。切换顺序时仍从排序后的第一页开始。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, playingIndex, line]);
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
  const currentIndex = playing ? playingIndex : (watched ? watched.index : current);
  const sources = Object.entries(v.lines || {});
  const noPlayable = !sources.length || !episodes.length;
  const overflow = sources.length > columns;
  const shown = sources.slice(0, columns);
  // 过渡期间保持顺序不变，完全收起后让选中的线路留在首行。
  if (!expanded && !closing && overflow && line && v.lines[line] && !shown.some(([name]) => name === line)) {
    shown[columns - 1] = [line, v.lines[line]];
  }
  function lineButton([name, source]) {
    return (
      <button
        key={name}
        type="button"
        className={"pc-line" + (name === line ? " on" : "")}
        aria-pressed={name === line}
        onClick={() => {
          if (expanded) toggleLines(false);
          onLine(name, currentIndex);
        }}
      >
        <span>{name}</span>
        <small>{source.episodes?.length || 0} 集{source.secret ? " · 加密源" : " · 直连"}</small>
      </button>
    );
  }
  function openLines() {
    if (!pc) return setLinesOpen(true);
    if (overflow) toggleLines(true);
    lineGrid.current?.querySelector("button")?.focus();
  }

  const mediaNode = (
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
          <button
            className="detail-play"
            type="button"
            aria-label="播放"
            disabled={noPlayable}
            onClick={() => onPlay(watched ? watched.index : current)}
          >
            <span>
              <PlayCircleFilled />
            </span>
          </button>
        </>
      )}
    </div>
  );

  const actionsNode = (
    <div className="detail-actions">
      <button
        type="button"
        className="detail-action"
        onClick={openLines}
        disabled={!Object.keys(v.lines || {}).length}
      >
        <RetweetOutlined />
        换源
      </button>
      <button type="button" className="detail-action" onClick={() => onPlay(currentIndex)}>
        <PlayCircleOutlined />
        试播
      </button>
      <button type="button" className={"detail-action" + (liked ? " on" : "")} onClick={onFav}>
        {liked ? <StarFilled /> : <StarOutlined />}
        收藏
      </button>
      <button type="button" className="detail-action" onClick={share}>
        <ShareAltOutlined />
        分享
      </button>
    </div>
  );

  const infoNode = (
    <>
      <h2 className="info-title">作品信息</h2>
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

      <h2 className="info-title">演职人员</h2>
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
          <h2 className="info-title">剧情简介</h2>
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
    </>
  );

  return (
    <div className={"page-pad detail-page" + (pc ? " pc" : "")}>
      {pc ? (
        <>
          <div className="pc-detail-top">
            <div className="pc-media">{mediaNode}</div>
            <div className="pc-info" role="region" aria-label="影片信息">
              <h1 className="detail-title pc-title" title={v.title || card?.title}>
                {v.title || card?.title}
              </h1>
              <div className="pc-meta">
                <span className="pc-status">{status}</span>
                {v.year ? <span>{v.year}</span> : null}
                {v.area ? <span>{v.area}</span> : null}
                {type ? <span>{type}</span> : null}
                {v.lang ? <span>{v.lang}</span> : null}
                {Number(v.comments) ? <span>{v.comments} 条评论</span> : null}
              </div>
              {watched ? (
                <div className="detail-hint">
                  上次看到 {episodes[watched.index]?.name || `第${watched.index + 1}集`} ·{" "}
                  {clock(watched.time)}
                </div>
              ) : (
                <div className="detail-hint">
                  {noPlayable
                    ? "暂无可播线路，请稍后重试"
                    : Object.keys(v.lines || {}).length > 1
                      ? "想看更多点击换源试试吧"
                      : v.content
                        ? v.content.slice(0, 40)
                        : "点击播放"}
                </div>
              )}

              {actionsNode}

              <h2 className="info-title line-title">
                播放线路
                {overflow && (
                  <button
                    className="line-toggle"
                    type="button"
                    aria-expanded={expanded}
                    aria-controls="detail-lines"
                    onClick={() => toggleLines(!expanded)}
                  >
                    {expanded ? "收起" : `全部 ${sources.length} 条`}
                    {expanded ? <UpOutlined /> : <DownOutlined />}
                  </button>
                )}
              </h2>
              <div className="pc-lines" ref={lineGrid}>
                {shown.map(lineButton)}
                {!sources.length && <span className="pc-line-empty">暂无可用线路</span>}
              </div>
              <div
                className={"pc-lines-more" + (expanded ? " expanded" : "")}
                id="detail-lines"
                ref={extraLines}
                inert={!expanded}
              >
                <div>
                  {overflow && (expanded || closing) && (
                    <div className="pc-lines-extra">{sources.slice(columns).map(lineButton)}</div>
                  )}
                </div>
              </div>

              {infoNode}
            </div>
          </div>

          <div className="pc-detail-bottom">
            <div className="detail-tabs pc-tabs">
              <div className="tabs">
                <button
                  type="button"
                  className={"detail-tab" + (pcTab === "eps" ? " on" : "")}
                  onClick={() => setPcTab("eps")}
                >
                  选集
                  {episodes.length ? <span className="cnt">{episodes.length}</span> : null}
                </button>
                <button
                  type="button"
                  className={"detail-tab" + (pcTab === "talk" ? " on" : "")}
                  onClick={() => setPcTab("talk")}
                >
                  评论
                  {Number(v.comments) ? <span className="cnt">{v.comments}</span> : null}
                </button>
              </div>
              {pcTab === "eps" && episodes.length > 1 && <EpisodeOrder order={order} />}
              <span className="pc-tab-note">
                {status}
                {episodes.length ? ` · 共${episodes.length}集` : ""}
              </span>
            </div>

            {pcTab === "eps" ? (
              <div className="pc-eps">
                {episodes.length ? (
                  <>
                    <div className="pc-ep-grid">
                      {pageEpisodes.map((idx) => {
                        const e = episodes[idx];
                        return (
                          <button
                            key={idx}
                            type="button"
                            className={"ep" + (idx === currentIndex ? " on" : "")}
                            title={e.name}
                            onClick={() => onPlay(idx)}
                          >
                            {e.name}
                          </button>
                        );
                      })}
                    </div>
                    <div className="pc-pager">
                      <button
                        type="button"
                        className="pc-page-btn"
                        disabled={pageSafe <= 1}
                        onClick={() => setEpPage(pageSafe - 1)}
                      >
                        上一页
                      </button>
                      <span>
                        {pageSafe} / {epPages}
                      </span>
                      <button
                        type="button"
                        className="pc-page-btn"
                        disabled={pageSafe >= epPages}
                        onClick={() => setEpPage(pageSafe + 1)}
                      >
                        下一页
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="legacy-note" style={{ textAlign: "center" }}>
                    该线路暂无剧集，试试换源
                  </div>
                )}
              </div>
            ) : (
              <div className="pc-comments">
                <Comments vid={card?.vodId} count={v.comments} readonly />
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {mediaNode}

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
                  上次看到 {episodes[watched.index]?.name || `第${watched.index + 1}集`} ·{" "}
                  {clock(watched.time)}
                </div>
              ) : (
                <div className="detail-hint">
                  {noPlayable
                    ? "暂无可播线路，请稍后重试"
                    : Object.keys(v.lines || {}).length > 1
                      ? "想看更多点击换源试试吧"
                      : v.content
                        ? v.content.slice(0, 40)
                        : "点击播放"}
                </div>
              )}

              {actionsNode}

              {/* 选集：只露出 3 个，点标题弹出完整面板（与原版一致） */}
              <div className="section-line">
                <button
                  type="button"
                  className="eps-title"
                  onClick={() => episodes.length && setEpsOpen(true)}
                >
                  <h3>选集</h3>
                </button>
                <button
                  type="button"
                  className="eps-more"
                  onClick={() => episodes.length && setEpsOpen(true)}
                >
                  <span className="muted">
                    {status}
                    {episodes.length ? ` · 共${episodes.length}集` : ""}
                    <RightOutlined style={{ fontSize: 10 }} />
                  </span>
                </button>
              </div>
              <div className="ep-row">
                {ordered.slice(0, 3).map((i) => (
                  <button
                    key={i}
                    type="button"
                    className={"ep" + (i === currentIndex ? " on" : "")}
                    onClick={() => onPlay(i)}
                    title={episodes[i].name}
                  >
                    {episodes[i].name}
                  </button>
                ))}
                {!episodes.length ? (
                  <div style={{ color: "#9aa0a6", fontSize: 13 }}>该线路暂无剧集，试试换源</div>
                ) : null}
              </div>

              <div className="intro-split">« 详情介绍 »</div>
              {infoNode}
            </div>
          ) : (
            <div className="detail-block">
              <Comments vid={card?.vodId} count={v.comments} />
            </div>
          )}

          {/* 换源面板 */}
          <div
            className={"xnm-sheet" + (linesOpen ? " open" : "")}
            onClick={() => setLinesOpen(false)}
          >
            <div className="xnm-sheet-panel" onClick={(e) => e.stopPropagation()}>
              <div className="xnm-sheet-head">
                <span>选择播放源</span>
                <button
                  type="button"
                  className="xnm-iconbtn"
                  onClick={() => setLinesOpen(false)}
                  aria-label="关闭"
                >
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
                      onLine(name, currentIndex);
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
          <div
            className={"xnm-sheet" + (epsOpen ? " open" : "")}
            onClick={() => setEpsOpen(false)}
          >
            <div className="xnm-sheet-panel eps" onClick={(e) => e.stopPropagation()}>
              <div className="xnm-sheet-head">
                <span>
                  选集 <small>{status}</small>
                </span>
                <EpisodeOrder order={order} />
                <button
                  type="button"
                  className="xnm-iconbtn"
                  onClick={() => setEpsOpen(false)}
                  aria-label="关闭"
                >
                  ×
                </button>
              </div>
              <div className="ep-grid full" key={order}>
                {ordered.map((i) => (
                  <button
                    key={i}
                    type="button"
                    className={"ep" + (i === currentIndex ? " on" : "")}
                    onClick={() => {
                      setEpsOpen(false);
                      onPlay(i);
                    }}
                    title={episodes[i].name}
                  >
                    {episodes[i].name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
