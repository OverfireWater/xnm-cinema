import React, { useEffect, useRef, useState } from "react";
import usePlayback from "./usePlayback";
import EpisodeOrder, { episodeIndices, useEpisodeOrder } from "./EpisodeOrder";
import { clock } from "./library";

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

function Icon({ d, size = 22, viewBox = "0 0 24 24" }) {
  return (
    <svg viewBox={viewBox} width={size} height={size} fill="currentColor" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const I = {
  play: "M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z",
  pause: "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z",
  next: "M6 5.14v13.72a1 1 0 0 0 1.5.86l9-6.86V19a1 1 0 0 0 2 0V5a1 1 0 0 0-2 0v6.14l-9-6.86A1 1 0 0 0 6 5.14z",
  prev: "M18 18.86V5.14a1 1 0 0 0-1.5-.86l-9 6.86V5a1 1 0 0 0-2 0v14a1 1 0 0 0 2 0v-6.14l9 6.86a1 1 0 0 0 1.5-.86z",
  full: "M4 4h6v2H6v4H4V4zm10 0h6v6h-2V6h-4V4zM4 14h2v4h4v2H4v-6zm14 0h2v6h-6v-2h4v-4z",
  lock: "M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9z",
  retry: "M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z",
  list: "M4 6h16v2H4zm0 5h16v2H4zm0 5h10v2H4z",
  close: "M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z",
};

export default function Player({
  item,
  record,
  save,
  close,
  onLine,
  onResolveEpisode,
  onExhausted,
  onPlaying,
  onIndex,
  lines = [],
  lineName = "",
}) {
  const {
    video,
    attach,
    index,
    line,
    ep,
    sources,
    failed,
    fallback,
    rate,
    setRate,
    buffering,
    select,
  } = usePlayback(item, record, save, { onResolveEpisode, onExhausted, onPlaying });
  const order = useEpisodeOrder();
  const [ctrl, setCtrl] = useState(true);
  const [locked, setLocked] = useState(false);
  const [menu, setMenu] = useState("");
  const [seek, setSeek] = useState(null);
  const [zoom, setZoom] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullError, setFullError] = useState(false);
  const [hover, setHover] = useState(false);
  const [dragging, setDragging] = useState(false);
  const hide = useRef(null);
  const pendingHover = useRef(null);
  const box = useRef(null);
  const barRef = useRef(null);

  useEffect(() => onIndex?.(index), [index, onIndex]);

  // Stay visible over the embedded player. In fullscreen, hide after idle
  // unless the pointer is on a control, a menu is open or a slider is held.
  const pinned = hover || dragging || locked || menu || seek !== null;
  useEffect(() => {
    if (ctrl && !pinned) hide.current = setTimeout(() => setCtrl(false), 3500);
    return () => clearTimeout(hide.current);
  }, [ctrl, pinned]);

  // Delay mounting controls for one short interval so a click intended to
  // reveal them cannot accidentally hit the newly mounted back button.
  function cancelReveal() {
    clearTimeout(pendingHover.current);
    pendingHover.current = null;
  }
  useEffect(() => cancelReveal, []);

  function reveal(e) {
    if (e.pointerType !== "mouse") return;
    const pin = !fullscreen || !!e.target.closest(".xp-top,.xp-bottom,button,.xp-panel");
    setHover(pin);
    if (!ctrl && !pendingHover.current) {
      pendingHover.current = setTimeout(() => {
        pendingHover.current = null;
        setCtrl(true);
      }, 100);
    }
    clearTimeout(hide.current);
    if (ctrl && !pin && !pinned) hide.current = setTimeout(() => setCtrl(false), 3500);
  }

  function leave(e) {
    if (e.pointerType !== "mouse") return;
    cancelReveal();
    setHover(false);
    clearTimeout(hide.current);
    if (!menu && !dragging && seek === null) setCtrl(false);
  }

  useEffect(() => {
    if (!dragging) return;
    const done = () => setDragging(false);
    window.addEventListener("pointerup", done);
    window.addEventListener("pointercancel", done);
    return () => {
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
    };
  }, [dragging]);

  useEffect(() => {
    if (!video) return;
    const t = () => setTime(video.currentTime || 0);
    const d = () => setDuration(Number.isFinite(video.duration) ? video.duration : 0);
    const v = () => {
      setVolume(video.volume);
      setMuted(video.muted);
    };
    video.addEventListener("timeupdate", t);
    video.addEventListener("durationchange", d);
    video.addEventListener("loadedmetadata", d);
    video.addEventListener("volumechange", v);
    v();
    return () => {
      video.removeEventListener("timeupdate", t);
      video.removeEventListener("durationchange", d);
      video.removeEventListener("loadedmetadata", d);
      video.removeEventListener("volumechange", v);
    };
  }, [video]);

  useEffect(() => {
    const el = box.current;
    const sync = () => {
      const active = (document.fullscreenElement || document.webkitFullscreenElement) === el;
      setFullscreen(active);
      setFullError(false);
      setZoom(false);
      setCtrl(true);
      setHover(false);
      if (active) el.focus({ preventScroll: true });
    };
    const escape = (e) => {
      if (e.key !== "Escape") return;
      if ((document.fullscreenElement || document.webkitFullscreenElement) === el) toggleFull();
      else setZoom(false);
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  useEffect(() => {
    if (!fullError) return;
    const id = setTimeout(() => setFullError(false), 3000);
    return () => clearTimeout(id);
  }, [fullError]);

  async function togglePip() {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return;
      }
      if (!video || !document.pictureInPictureEnabled) return;
      await video.requestPictureInPicture();
    } catch {
      /* 当前浏览器或媒体不支持画中画 */
    }
  }

  async function toggleFull() {
    const el = box.current;
    if (!el) return;
    const active = document.fullscreenElement || document.webkitFullscreenElement;
    try {
      if (active === el) {
        await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        await (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      }
    } catch {
      setFullError(true);
    }
  }

  function togglePlay() {
    if (!video) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }

  function seekBy(sec) {
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.min(video.duration, Math.max(0, video.currentTime + sec));
  }

  function toggleMute() {
    if (!video) return;
    video.muted = !video.muted;
  }

  function onPlayerKey(e) {
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      if (!e.repeat) toggleFull();
      return;
    }
    const tag = e.target?.tagName;
    if (["INPUT", "BUTTON", "TEXTAREA", "SELECT", "A"].includes(tag)) return;
    if (e.key === " " || e.key === "k") {
      e.preventDefault();
      togglePlay();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seekBy(-5);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      seekBy(5);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (video) video.volume = Math.min(1, video.volume + 0.05);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (video) video.volume = Math.max(0, video.volume - 0.05);
    } else if (e.key === "m" || e.key === "M") {
      e.preventDefault();
      toggleMute();
    }
  }

  function pickEpisode(i) {
    const target = item.episodes?.[i];
    if (!target) return;
    setMenu("");
    if (onResolveEpisode) onResolveEpisode(i);
    else select(i);
  }

  const pct = duration ? (seek ?? time) / duration : 0;
  const showPanel = ctrl || locked || menu || failed;

  return (
    <div
      ref={box}
      className={
        "xp" +
        (fullscreen ? " is-full" : "") +
        (zoom ? " is-zoom" : "") +
        (showPanel ? " show" : "")
      }
      tabIndex={0}
      role="region"
      aria-label={`播放器：${item.title}`}
      onKeyDown={onPlayerKey}
      onPointerDownCapture={cancelReveal}
      onPointerEnter={reveal}
      onPointerMove={reveal}
      onPointerLeave={leave}
      onFocus={(e) => { if (e.target.matches(":focus-visible") && e.target !== box.current) setCtrl(true); }}
      onClick={(e) => {
        e.stopPropagation();
        if (menu) return setMenu("");
        setCtrl((c) => !c);
      }}
    >
      <video ref={attach} playsInline />
      {fullError && <div role="status" className="xp-notice">全屏切换失败，请检查当前窗口是否支持全屏</div>}

      {/* 加载 */}
      {buffering && !failed ? (
        <div className="xp-spin">
          <span className="spinner" />
        </div>
      ) : null}

      {/* 失败：与原版一致，居中提示 + 换源 / 重试 */}
      {failed ? (
        <div className="xp-fail" onClick={(e) => e.stopPropagation()}>
          <div className="xp-fail-text">
            {item.local || /^(blob:|data:)/.test(item.episodes?.[index]?.url || "")
              ? "本地视频无法播放，请确认浏览器支持该格式"
              : "视频加载失败"}
          </div>
          <div className="xp-fail-btns">
            {fullscreen && <button type="button" onClick={toggleFull}>退出全屏</button>}
            <button type="button" onClick={close}>返回</button>
            {lines.length > 1 && (
              <button type="button" onClick={() => setMenu("line")}>
                <Icon d={I.list} size={16} /> 换源
              </button>
            )}
            <button type="button" onClick={() => onResolveEpisode ? onResolveEpisode(index) : select(index, line)}>
              <Icon d={I.retry} size={16} /> 重试
            </button>
          </div>
        </div>
      ) : null}

      {/* 控制层 */}
      {showPanel && !failed ? (
        <div className="xp-ctrl" onClick={(e) => e.stopPropagation()}>
          <div className="xp-top">
            <button type="button" className="xp-btn" aria-label="返回" onClick={close}>
              <Icon d="M15.4 5 8.4 12l7 7 1.4-1.4-5.6-5.6 5.6-5.6z" />
            </button>
            <div className="xp-title" onClick={(e) => e.stopPropagation()}>
              <div className="xp-title-name">
                {item.title}
                {item.episodes?.length > 1 ? ` · ${ep.name}` : ""}
              </div>
              {lineName ? <div className="xp-title-line">{lineName}</div> : null}
            </div>
            <button
              type="button"
              className={"xp-btn" + (locked ? " on" : "")}
              aria-label="锁定"
              onClick={() => setLocked((v) => !v)}
            >
              <Icon d={I.lock} size={20} />
            </button>
          </div>

          {!locked ? (
            <>
              <div className="xp-center">
                {item.episodes?.length > 1 && index > 0 ? (
                  <button type="button" className="xp-btn big" aria-label="上一集" onClick={() => pickEpisode(index - 1)}>
                    <Icon d={I.prev} size={30} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="xp-btn big"
                  aria-label={video?.paused ? "播放" : "暂停"}
                  onClick={() => video?.paused ? video.play().catch(() => {}) : video?.pause()}
                >
                  <Icon d={video?.paused ? I.play : I.pause} size={38} />
                </button>
                {item.episodes?.length > 1 && index + 1 < item.episodes.length ? (
                  <button type="button" className="xp-btn big" aria-label="下一集" onClick={() => pickEpisode(index + 1)}>
                    <Icon d={I.next} size={30} />
                  </button>
                ) : null}
              </div>

              <div className="xp-bottom">
                <div className="xp-menus">
                  {item.episodes?.length > 1 ? (
                    <button type="button" className={"xp-chip" + (menu === "ep" ? " on" : "")} onClick={() => setMenu(menu === "ep" ? "" : "ep")}>
                      选集
                    </button>
                  ) : null}
                  {lines.length > 1 ? (
                    <button type="button" className={"xp-chip" + (menu === "line" ? " on" : "")} onClick={() => setMenu(menu === "line" ? "" : "line")}>
                      换源
                    </button>
                  ) : null}
                  {!item.live ? (
                    <button type="button" className={"xp-chip" + (menu === "rate" ? " on" : "")} onClick={() => setMenu(menu === "rate" ? "" : "rate")}>
                      {rate === 1 ? "倍速" : `${rate}x`}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={"xp-chip" + (zoom ? " on" : "")}
                    hidden={fullscreen}
                    aria-label="放大"
                    onClick={() => setZoom((z) => !z)}
                  >
                    {zoom ? "还原" : "放大"}
                  </button>
                  {document.pictureInPictureEnabled && video?.requestPictureInPicture && (
                    <button type="button" className="xp-chip" aria-label="画中画" onClick={togglePip}>
                      画中画
                    </button>
                  )}
                  <span className="xp-flex" />
                  <button
                    type="button"
                    className="xp-chip"
                    aria-label={muted ? "取消静音" : "静音"}
                    title={muted ? "取消静音" : "静音"}
                    onClick={toggleMute}
                  >
                    {muted ? "静音" : "音量"}
                  </button>
                  <input
                    type="range"
                    className="xp-vol"
                    min="0"
                    max="1"
                    step="0.05"
                    aria-label="音量"
                    onPointerDown={() => setDragging(true)}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      if (!video) return;
                      const v = Number(e.target.value);
                      video.volume = v;
                      video.muted = v === 0;
                    }}
                  />
                  <button type="button" className="xp-btn" aria-label={fullscreen ? "退出全屏" : "全屏"} title={fullscreen ? "退出全屏 (Esc)" : "全屏 (F)"} onClick={toggleFull}>
                    <Icon d={I.full} size={20} />
                  </button>
                </div>

                <div
                  ref={barRef}
                  className="xp-bar"
                  role="slider"
                  tabIndex={0}
                  aria-label="播放进度"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration)}
                  aria-valuenow={Math.round(seek ?? time)}
                  aria-valuetext={`${clock(seek ?? time)} / ${clock(duration)}`}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (!duration) return;
                    if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      e.stopPropagation();
                      seekBy(-5);
                    } else if (e.key === "ArrowRight") {
                      e.preventDefault();
                      e.stopPropagation();
                      seekBy(5);
                    } else if (e.key === "Home") {
                      e.preventDefault();
                      if (video) video.currentTime = 0;
                    } else if (e.key === "End") {
                      e.preventDefault();
                      if (video) video.currentTime = duration;
                    }
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (!duration) return;
                    const seekTo = (ev) => {
                      const r = barRef.current?.getBoundingClientRect();
                      if (!r) return 0;
                      const p = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
                      setSeek(p * duration);
                      return p;
                    };
                    seekTo(e);
                    const move = (ev) => seekTo(ev);
                    const up = (ev) => {
                      const p = seekTo(ev);
                      if (video) video.currentTime = p * duration;
                      setSeek(null);
                      window.removeEventListener("pointermove", move);
                      window.removeEventListener("pointerup", up);
                      window.removeEventListener("pointercancel", up);
                    };
                    window.addEventListener("pointermove", move);
                    window.addEventListener("pointerup", up);
                    window.addEventListener("pointercancel", up);
                  }}
                >
                  <div className="xp-bar-track" />
                  <div className="xp-bar-fill" style={{ width: pct * 100 + "%" }} />
                  <div className="xp-bar-knob" style={{ left: pct * 100 + "%" }} />
                </div>
                <div className="xp-time">
                  <span>{clock(seek ?? time)}</span>
                  <span>{duration ? `/ ${clock(duration)}` : ""}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="xp-locked-hint">已锁定，点击锁按钮解除</div>
          )}
        </div>
      ) : null}

      {/* 侧边面板：选集 / 换源 / 倍速 */}
      {menu && !locked ? (
        <div className="xp-panel" onClick={(e) => e.stopPropagation()}>
          <div className="xp-panel-head">
            <span>{menu === "ep" ? "选集" : menu === "line" ? "换源" : "倍速"}</span>
            {menu === "ep" && <EpisodeOrder order={order} />}
            <button type="button" className="xp-btn" aria-label="关闭" onClick={() => setMenu("")}>
              <Icon d={I.close} size={20} />
            </button>
          </div>
          <div className="xp-panel-body" key={menu + order}>
            {menu === "ep"
              ? episodeIndices(item.episodes, order).map((i) => (
                  <button
                    key={i}
                    type="button"
                    className={"xp-cell" + (i === index ? " on" : "")}
                    onClick={() => pickEpisode(i)}
                  >
                    {item.episodes[i].name}
                    {record?.index === i && record.time > 3 && i !== index ? (
                      <span className="xp-cell-sub">{clock(record.time)}</span>
                    ) : null}
                  </button>
                ))
              : menu === "line"
                ? lines.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={"xp-cell" + (n === lineName ? " on" : "")}
                      onClick={() => {
                        setMenu("");
                        onLine?.(n, index);
                      }}
                    >
                      {n}
                    </button>
                  ))
                : RATES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={"xp-cell" + (rate === r ? " on" : "")}
                      onClick={() => {
                        setRate(r);
                        setMenu("");
                      }}
                    >
                      {r === 1 ? "正常" : `${r}x`}
                    </button>
                  ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
