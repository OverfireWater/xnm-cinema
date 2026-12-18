import { useEffect, useRef, useState } from "react";

export default function usePlayback(item, record, save, onResolveEpisode) {
  const live = Boolean(item.live);
  const [video, attach] = useState(null);
  const [rate, setRate] = useState(1);
  const [route, setRoute] = useState(() => ({
    index:
      item.startIndex ??
      (item.episodes[record?.index] ? Number(record.index) : 0),
    line: 0,
    tried: [],
  }));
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
  progress.current = save;
  function select(index, line = 0, keep = []) {
    setRoute({ index, line, tried: keep });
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
    const fail = () => {
      if (gone || failedOnce) return;
      failedOnce = true;
      clearTimeout(timer);
      const attempted = [...tried, url];
      const next = sources.findIndex((s) => !attempted.includes(s.url));
      if (next < 0) setFailed(true);
      else setRoute({ index, line: next, tried: attempted });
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
      clearTimeout(timer);
      setBuffering(false);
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
        const nextEp = item.episodes[next];
        const nextUrl = nextEp?.sources?.[0]?.url || nextEp?.url || "";
        if (/^https?:\/\//.test(nextUrl) || !onResolveEpisode) select(next);
        else onResolveEpisode(next);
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
    watch();
    if (isHls && !video.canPlayType("application/vnd.apple.mpegurl")) {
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
    } else video.src = url;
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
