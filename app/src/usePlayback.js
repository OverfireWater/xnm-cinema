import { useEffect, useMemo, useRef, useState } from "react";

export default function usePlayback(item, record, save, handlers) {
  const callbacks = useRef(handlers);
  useEffect(() => { callbacks.current = handlers; }, [handlers]);
  const live = Boolean(item.live);
  const [video, attach] = useState(null);
  const [rate, setRate] = useState(1);
  // 同一部影片保留播放器外壳、全屏和倍速。新的播放请求只重置选集和线路内的尝试记录。
  const [selection, setSelection] = useState(null);
  const initialIndex = useRef(record?.index);
  const initial = useMemo(() => ({
    index: item.startIndex ?? (item.episodes[initialIndex.current] ? Number(initialIndex.current) : 0),
    line: 0,
    tried: [],
  }), [item]);
  const route = selection?.item === item ? selection : initial;
  const { index, line, tried } = route;
  const ep = item.episodes[index];
  const sources = ep.sources?.length
    ? ep.sources
    : [{ name: "默认线路", url: ep.url }];
  const url = sources[line].url;
  const isHls =
    Boolean(ep.hls || sources[line]?.hls) ||
    /\.m3u8($|[?#])/i.test(url || "");
  const [failed, setFailed] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const positions = useRef({
    ...record?.positions,
    ...(record && { [record.index]: record.time }),
  });
  const progress = useRef(save);
  useEffect(() => { progress.current = save; }, [save]);
  function select(index, line = 0, keep = []) {
    setSelection({ item, index, line, tried: keep });
  }
  useEffect(() => {
    if (video) video.defaultPlaybackRate = video.playbackRate = rate;
  }, [video, rate]);
  useEffect(() => {
    if (!video) return;
    let gone = false,
      failedOnce = false,
      hls,
      lock,
      timer,
      last = 0;
    setFailed(false);
    const sync = () => {
      if (live || !(video.currentTime > 0 || video.ended)) return;
      const time = video.ended ? 0 : video.currentTime;
      positions.current[index] = time;
      progress.current({
        index,
        time,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        positions: { ...positions.current },
      });
    };
    const fail = async () => {
      if (gone || failedOnce) return;
      failedOnce = true;
      clearTimeout(timer);
      const attempted = [...tried, url];
      const next = sources.findIndex((s) => !attempted.includes(s.url));
      if (next >= 0) {
        select(index, next, attempted);
        return;
      }
      sync();
      setBuffering(true);
      const switching = await callbacks.current.onExhausted?.(index);
      if (!gone && !switching) {
        setBuffering(false);
        setFailed(true);
      }
    };
    function watch() {
      clearTimeout(timer);
      timer = setTimeout(fail, 20000);
    }
    const release = () => {
      lock?.release().catch(() => {});
      lock = null;
    };
    const keepAwake = async () => {
      if (
        !video.paused &&
        !lock &&
        navigator.wakeLock &&
        document.visibilityState === "visible"
      ) {
        try {
          lock = await navigator.wakeLock.request("screen");
          if (gone || video.paused) release();
          else
            lock.onrelease = () => {
              lock = null;
            };
        } catch {}
      }
    };
    document.addEventListener("visibilitychange", keepAwake);
    window.addEventListener("pagehide", sync);
    video.onplay = keepAwake;
    video.onwaiting = watch;
    setBuffering(true);
    video.onplaying = () => {
      if (gone || failedOnce) return;
      clearTimeout(timer);
      setBuffering(false);
      callbacks.current.onPlaying?.(index);
    };
    video.oncanplay = () => clearTimeout(timer);
    video.onpause = () => {
      clearTimeout(timer);
      sync();
      release();
      setBuffering(false);
    };
    video.onseeking = () => !video.paused && setBuffering(true);
    video.onseeked = () => setBuffering(false);
    video.ontimeupdate = () => {
      if (Date.now() - last > 3000) {
        sync();
        last = Date.now();
      }
    };
    video.onerror = fail;
    video.onended = () => {
      if (gone || failedOnce) return;
      sync();
      const watchedEnough =
        !Number.isFinite(video.duration) ||
        video.duration <= 0 ||
        video.currentTime > Math.min(30, video.duration * 0.5);
      if (live) fail();
      else if (
        watchedEnough &&
        localStorage.getItem("xnm.v1.autonext") !== "false" &&
        index + 1 < item.episodes.length
      ) {
        const next = index + 1;
        if (callbacks.current.onResolveEpisode) callbacks.current.onResolveEpisode(next);
        else select(next);
      }
    };
    video.onloadedmetadata = () => {
      const time = positions.current[index];
      if (
        !live &&
        (localStorage.getItem("xnm.v1.resume") !== "false" ||
          line !== 0 ||
          tried.length) &&
        time > 0 &&
        time < video.duration - 2
      )
        video.currentTime = time;
      video.play().catch((e) => {
        if (e.name === "NotAllowedError") clearTimeout(timer);
        else if (e.name !== "AbortError") fail();
      });
    };
    if (!url) {
      // 所有线路均解析失败，由播放器统一显示可重试的失败面板。
      setBuffering(false);
      setFailed(true);
    } else watch();
    if (url && isHls && !video.canPlayType("application/vnd.apple.mpegurl")) {
      import("hls.js")
        .then(({ default: Hls }) => {
          if (gone) return;
          if (!Hls.isSupported()) return fail();
          hls = new Hls();
          hls.on(Hls.Events.ERROR, (_, e) => {
            if (e.fatal) fail();
          });
          hls.loadSource(url);
          hls.attachMedia(video);
        })
        .catch(fail);
    } else if (url) video.src = url;
    return () => {
      gone = true;
      setBuffering(false);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", keepAwake);
      window.removeEventListener("pagehide", sync);
      release();
      sync();
      video.onplay =
        video.onpause =
        video.onwaiting =
        video.onplaying =
        video.oncanplay =
        video.onseeking =
        video.onseeked =
        video.ontimeupdate =
        video.onerror =
        video.onended =
        video.onloadedmetadata =
          null;
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
  }, [video, route, url, live, item.episodes.length, isHls]);
  return {
    video,
    attach,
    index,
    line,
    ep,
    sources,
    url,
    select,
    failed,
    fallback: tried.length > 0,
    buffering,
    rate,
    setRate,
  };
}
