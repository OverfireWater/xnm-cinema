import React, { Suspense, useEffect, useMemo, useState } from "react";
import {
  App as AntApp,
  Modal,
  Input,
  Button,
  Segmented,
  Form,
  Upload,
  Alert,
  Typography,
  Switch,
} from "antd";
import {
  SearchOutlined,
  LeftOutlined,
  FolderOpenOutlined,
  UploadOutlined,
  CloudDownloadOutlined,
} from "@ant-design/icons";
import { clearSearches } from "./searchHistory";
import DesktopSearch from "./DesktopSearch";
import Browse, { GENRES } from "./Browse";
import { parseList, persistent, source } from "./library";
import classics from "./classics.json";
import xianni from "./xianni.json";
import zhetian from "./zhetian.json";
import { films, catalog } from "./library";
import Player from "./Player";
import { account } from "./sync";
import {
  videoDetail as xnmDetail,
  toLines as xnmLines,
  resolvePlayUrl as xnmResolve,
} from "./xnmCrypto";
import { TabBar, IcpFooter, Poster } from "./ui";
const Downloads = React.lazy(() => import("./Downloads"));
const SearchPage = React.lazy(() => import("./pages/SearchPage"));
const DetailPage = React.lazy(() => import("./pages/DetailPage"));
const ProfilePage = React.lazy(() => import("./pages/ProfilePage"));
const HistoryPage = React.lazy(() => import("./pages/HistoryPage"));
const RankingPage = React.lazy(() => import("./pages/RankingPage"));

const { Text, Paragraph } = Typography;

const desktopQuery = window.matchMedia("(min-width: 1024px)");
const LINUX_PACKAGE = import.meta.env.VITE_QINGJU_DEB_VERSION;
const APP_VERSION =
  LINUX_PACKAGE?.split("-")[0] || import.meta.env.VITE_QINGJU_DESKTOP_VERSION || "2.4.3";
const PLATFORM = import.meta.env.VITE_QINGJU_PLATFORM;
const DesktopUpdate =
  PLATFORM === "windows" || PLATFORM === "linux" ? React.lazy(() => import("./DesktopUpdate")) : null;

const BASE = [...classics, xianni, zhetian, ...catalog, ...films];

export default function App() {
  const { message, modal } = AntApp.useApp();
  const [route, setRoute] = useState("home");
  const [backTo, setBackTo] = useState("home");
  const [genre, setGenre] = useState("首页");
  const [searchInit, setSearchInit] = useState("");
  const [searchRun, setSearchRun] = useState(0);
  const [desktop, setDesktop] = useState(desktopQuery.matches);
  useEffect(() => {
    const sync = () => setDesktop(desktopQuery.matches);
    desktopQuery.addEventListener("change", sync);
    return () => desktopQuery.removeEventListener("change", sync);
  }, []);

  const sideIndicator = React.useRef(null);
  React.useLayoutEffect(() => {
    const indicator = sideIndicator.current;
    if (!indicator) return;
    const side = indicator.parentElement;
    const selected = side.querySelector(".xnm-cat.on, .xnm-tab.on");
    indicator.hidden = !selected;
    if (!selected) return;

    // 分类和底部导航共用一个色块，坐标相对侧栏的滚动内容计算。
    let lastTop;
    const place = () => {
      const box = selected.getBoundingClientRect();
      const bounds = side.getBoundingClientRect();
      const top = box.top - bounds.top + side.scrollTop;
      // 同一选项随窗口缩放而移动时直接对齐，避免色块延迟或撑出滚动条。
      if (lastTop !== undefined && lastTop !== top) indicator.classList.remove("can-slide");
      lastTop = top;
      indicator.style.left = `${box.left - bounds.left + side.scrollLeft}px`;
      indicator.style.width = `${box.width}px`;
      indicator.style.height = `${box.height}px`;
      indicator.style.transform = `translateY(${top}px)`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(side);
    observer.observe(side.querySelector(".xnm-head"));
    observer.observe(selected);
    return () => observer.disconnect();
  }, [desktop, route, genre]);

  const [counts, count] = persistent("views", {});
  const [imports, store] = persistent("library", []);
  const [stars, star] = persistent("stars", []);
  const [history, update] = persistent("history", {});
  const [files, load] = useState([]);
  const [sub, subscribe] = persistent("subscription", "");
  const [busy, working] = useState(false);
  const [err, error] = useState("");

  const [detailState, setDetailState] = useState(null);
  const [pendingEp, setPendingEp] = useState(null);
  const [adding, add] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [period, setPeriod] = useState("本周热播");
  const [showUpdate, setShowUpdate] = useState(false);
  const [desktopUpdateReady, setDesktopUpdateReady] = useState(!DesktopUpdate);
  React.useLayoutEffect(() => {
    if (!DesktopUpdate) return undefined;
    const onReady = () => setDesktopUpdateReady(true);
    window.addEventListener("qingju-update-ready", onReady, { once: true });
    // A missing native bridge should never block the media library indefinitely.
    const fallback = window.setTimeout(onReady, 3000);
    return () => {
      window.clearTimeout(fallback);
      window.removeEventListener("qingju-update-ready", onReady);
    };
  }, []);

  const [active, play] = useState(null);
  const [resolving, setResolving] = useState("");
  const [playingIndex, setPlayingIndex] = useState(0);
  const playbackRequest = React.useRef(0);
  const announced = React.useRef(0);
  const detailRequest = React.useRef(0);
  useEffect(() => {
    if (route !== "detail") {
      playbackRequest.current++;
      setResolving("");
      setPendingEp(null);
      play((item) => (item?.vodId || item?.xnm ? null : item));
    }
  }, [route]);

  const indexAll = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const x of [...BASE, ...imports, ...files]) {
      if (!x || !x.id || seen.has(x.id)) continue;
      seen.add(x.id);
      list.push(x);
    }
    return list;
  }, [imports, files]);

  const itemById = useMemo(() => {
    const m = new Map();
    for (const x of indexAll) m.set(x.id, x);
    return m;
  }, [indexAll]);

  function buildUrl(nextRoute, nextGenre = genre, card, query = searchInit) {
    const p = new URLSearchParams();
    if (nextRoute === "home" && nextGenre && nextGenre !== "首页") p.set("cat", nextGenre);
    else if (nextRoute === "rank" || nextRoute === "me") p.set("tab", nextRoute);
    else if (nextRoute === "detail" && card?.vodId) p.set("id", String(card.vodId));
    else if (nextRoute === "search" && query) p.set("q", query);
    const qs = p.toString();
    return location.pathname + (qs ? "?" + qs : "");
  }
  function pushUrl(nextRoute, nextGenre, card, query) {
    try {
      // 历史、收藏等页面没有独立 URL，仅在当前浏览器的历史条目中记录来源。
      window.history.replaceState({ ...window.history.state, route, backTo, genre, searchInit }, "");
      window.history.pushState(
        { internal: true, route: nextRoute, backTo: route },
        "",
        buildUrl(nextRoute, nextGenre, card, query),
      );
    } catch {
      /* 忽略受限环境下的 history 写入 */
    }
  }
  function returnFromHeader() {
    if (window.history.state?.internal) window.history.back();
    else go(backTo === route ? "home" : backTo);
  }
  function nav(key) {
    if (key === "home") setGenre("首页");
    setRoute(key);
    setBackTo("home");
    pushUrl(key, key === "home" ? "首页" : genre);
    window.scrollTo(0, 0);
  }
  function openGenre(g) {
    setGenre(g);
    setRoute("home");
    setBackTo("home");
    pushUrl("home", g);
    window.scrollTo(0, 0);
  }
  function openSearch(initial = "") {
    setSearchRun((n) => n + 1);
    if (route === "search" && initial === searchInit) {
      window.scrollTo(0, 0);
      return;
    }
    setSearchInit(initial);
    if (route !== "search") setBackTo(route);
    setRoute("search");
    pushUrl("search", genre, null, initial);
    window.scrollTo(0, 0);
  }
  function go(key, back) {
    setBackTo(back || "home");
    setRoute(key);
    pushUrl(key);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    const apply = (fromPop) => {
      const p = new URLSearchParams(location.search);
      const saved = window.history.state;
      setBackTo(saved?.backTo || "home");
      if (GENRES.includes(saved?.genre)) setGenre(saved.genre);
      const id = p.get("id");
      const cat = p.get("cat");
      const tab = p.get("tab");
      const q = p.get("q");
      if (id && /^\d+$/.test(id)) {
        openDetail({ id: "xnm:" + id, vodId: Number(id), xnm: true, title: "" }, fromPop);
      } else if (tab === "rank" || tab === "me") {
        setRoute(tab);
      } else if (cat && GENRES.includes(cat)) {
        setGenre(cat);
        setRoute("home");
      } else if (["history", "favorites", "downloads"].includes(saved?.route)) {
        setRoute(saved.route);
      } else if (q || saved?.route === "search") {
        setSearchInit(q || saved?.searchInit || "");
        setRoute("search");
      } else {
        setRoute("home");
        setGenre("首页");
      }
    };
    apply(true);
    const onPop = () => {
      apply(true);
      window.scrollTo(0, 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------- 详情 ------------------------- */
  function buildView(card, raw) {
    if (raw) {
      const vi = raw.vod_info || {};
      const lines = xnmLines(raw);
      const names = Object.keys(lines);
      return {
        card,
        raw,
        line: names[0] || "",
        view: {
          id: card.id,
          title: vi.vod_name || card.title,
          art: vi.vod_pic || card.art,
          remarks: vi.vod_remarks || "",
          status: vi.vod_isend
            ? "已完结"
            : vi.vod_remarks
              ? /更新|全/.test(vi.vod_remarks)
                ? vi.vod_remarks
                : `更新至${vi.vod_remarks}集`
              : "",
          year: vi.vod_year || "",
          area: vi.vod_area || "",
          lang: vi.vod_lang || "",
          genre: vi.vod_class || "",
          actor: vi.vod_actor || "",
          director: vi.vod_director || "",
          content: vi.vod_blurb || vi.vod_content || "",
          comments: raw.comment_count || 0,
          lines,
          lineNames: names,
        },
      };
    }
    const lines = {
      本站: {
        episodes: (card.episodes || []).map((e) => ({ name: e.name, url: e.url })),
      },
    };
    return {
      card,
      raw: null,
      line: "本站",
      view: {
        id: card.id,
        title: card.title,
        art: card.art || card.pic || "",
        remarks: card.remarks || card.status || "",
        status: card.status || "",
        year: card.year || "",
        area: card.area || "",
        lang: card.lang || "",
        genre: card.genre || "",
        actor: card.actor || "",
        director: card.director || "",
        content: card.desc || card.content || "",
        comments: 0,
        lines,
        lineNames: ["本站"],
      },
    };
  }

  function openDetail(card, fromPop = false) {
    if (!card) return;
    const request = ++detailRequest.current;
    if (!fromPop && route !== "detail") {
      setBackTo(route);
      pushUrl("detail", genre, card);
    }
    setRoute("detail");
    window.scrollTo(0, 0);
    if (detailState?.view && detailState.card.id === card.id) return;
    playbackRequest.current++;
    setResolving("");
    play(null);
    if (card.xnm || card.vodId) {
      const vodId = card.vodId || Number(String(card.id).replace(/\D/g, ""));
      setDetailState({ loading: true, error: "", card });
      xnmDetail(vodId)
        .then((raw) => request === detailRequest.current && setDetailState(buildView(card, raw)))
        .catch(
          (e) =>
            request === detailRequest.current &&
            setDetailState({
              loading: false,
              error: e?.message || "详情加载失败，请重试",
              card,
            }),
        );
    } else {
      setDetailState(buildView(card, null));
    }
  }

  function makeItem(lineName, index = 0) {
    const ds = detailState;
    if (!ds?.view) return null;
    const line = ds.view.lines[lineName] || { episodes: [] };
    const episodes = (line.episodes || []).map((e, i) => {
      const plain = /^https?:\/\//.test(e.url || "");
      return {
        name: e.name || `第${i + 1}集`,
        url: plain ? e.url : "",
        token: e.url,
        code: line.code,
        parseApi: line.parseApi,
        secret: !!line.secret,
        sources: e.sources?.length ? e.sources.filter((source) => source.url) : plain ? [{ name: lineName, url: e.url }] : [],
      };
    });
    return {
      ...ds.card,
      id: ds.card.id,
      vodId: ds.card.vodId,
      xnm: ds.card.xnm,
      title: ds.view.title,
      art: ds.view.art,
      desc: ds.view.content,
      episodes,
      lineName,
      lineNames: ds.view.lineNames || [lineName],
      startIndex: index,
    };
  }

  // 一次选集对应一条尝试链。解析失败直接继续，媒体失败则由播放器耗尽同线路地址后续接。
  async function startPlay(index = 0, preferred = detailState?.line, tried = []) {
    const view = detailState?.view;
    if (!view) return false;
    const first = preferred || view.lineNames[0];
    const original = view.lines[first]?.episodes[index];
    if (!original) {
      message.warning("该线路没有这一集");
      return false;
    }
    const request = ++playbackRequest.current;
    const attempted = new Set(tried);
    const number = (ep) => ep.name?.match(/^第?0*(\d+)(?:集|话|期)?$/)?.[1];
    for (const name of [first, ...view.lineNames]) {
      if (attempted.has(name)) continue;
      attempted.add(name);
      const targetEp = view.lines[name]?.episodes[index];
      // 短线路不能退回末集，跳过中间缺集导致编号错位的线路。
      if (!targetEp || (number(original) && number(targetEp) && number(original) !== number(targetEp))) continue;
      const item = makeItem(name, index);
      const ep = item.episodes[index];
      if (!ep.sources.length) {
        if (!ep.token) continue;
        setResolving(`${name} · ${ep.name}`);
        try {
          const resolved = await xnmResolve({
            token: ep.token, code: ep.code, api: ep.parseApi, secret: ep.secret,
          });
          if (request !== playbackRequest.current) return true;
          if (!resolved?.url) continue;
          ep.url = resolved.url;
          ep.hls = !!resolved.hls;
          ep.sources = [{ name, url: ep.url, hls: ep.hls }];
        } catch {
          if (request !== playbackRequest.current) return true;
          continue;
        }
      }
      setResolving("");
      setPlayingIndex(index);
      setDetailState((s) => ({ ...s, line: name }));
      play({ ...item, request, tried: [...attempted], autoSwitch: tried.length > 0 || name !== first });
      return true;
    }
    setResolving("");
    if (!tried.length) {
      // 首次播放时连一条可用地址也没解析到，仍挂载播放器以提供重试和手动换源。
      setPlayingIndex(index);
      setDetailState((s) => ({ ...s, line: first }));
      play({ ...makeItem(first, index), request, tried: [...attempted] });
    }
    return false;
  }

  function exhausted(index) {
    if (active.request !== playbackRequest.current) return true;
    return startPlay(index, active.lineName, active.tried);
  }

  function playing() {
    if (active.autoSwitch && active.request === playbackRequest.current && announced.current !== active.request) {
      announced.current = active.request;
      message.info(`当前线路不可用，已切换到「${active.lineName}」`);
    }
  }

  useEffect(() => {
    if (detailState?.view && pendingEp != null) {
      const at = pendingEp.index;
      setPendingEp(null);
      startPlay(at);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailState?.view, pendingEp]);

  function switchLine(name, index = playingIndex) {
    startPlay(index, name);
  }

  function closePlayer() {
    playbackRequest.current++;
    setResolving("");
    if (active?.offline && active.episodes?.[0]?.url) URL.revokeObjectURL(active.episodes[0].url);
    play(null);
  }

  /* 收藏时把卡片快照一起存，线上条目不在本地索引里也能在收藏页回显 */
  const [starCards, saveStarCards] = persistent("starCards", {});
  function toggleStar(x) {
    if (!x) return;
    if (stars.includes(x.id)) {
      star(stars.filter((i) => i !== x.id));
      const next = { ...starCards };
      delete next[x.id];
      saveStarCards(next);
    } else {
      star([x.id, ...stars]);
      saveStarCards({ ...starCards, [x.id]: x });
    }
  }

  function openItem(x) {
    if (!x) return;
    if (x.xnm || x.vodId) {
      openDetail(x);
      return;
    }
    play({ ...x, live: x.live, offline: x.offline });
    window.scrollTo(0, 0);
  }

  function resumeHistory(r) {
    if (r.meta?.vodId) {
      setPendingEp({ index: r.index || 0 });
      openDetail({
        id: r.id,
        xnm: true,
        vodId: r.meta.vodId,
        title: r.meta.title,
        art: r.meta.art,
      });
      return;
    }
    const x = itemById.get(r.id) || imports.find((y) => y.id === r.id);
    if (x) play({ ...x, startIndex: r.index || 0, live: x.live });
    else message.info("该记录的影片已不在片库中");
  }

  /* ------------------------- 播放记录 ------------------------- */
  const recorded = React.useRef(false);
  const now = new Date();
  const monday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - ((now.getDay() + 6) % 7),
  ).getTime();
  const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

  function save(r) {
    if (!active) return;
    if (!recorded.current && r.time > 0) {
      recorded.current = true;
      const old = counts[active.id];
      count({
        ...counts,
        [active.id]: {
          monday,
          month,
          total: (old?.total || 0) + 1,
          week: old?.monday === monday ? (old.week || 0) + 1 : 1,
          monthly: old?.month === month ? (old.monthly || 0) + 1 : 1,
        },
      });
    }
    update({
      ...history,
      [active.id]: {
        ...r,
        date: Date.now(),
        episodeName: active.episodes?.[r.index]?.name || null,
        meta: {
          vodId:
            active.vodId ||
            (String(active.id).startsWith("xnm:") ? Number(String(active.id).slice(4)) : null),
          title: active.title,
          art: active.art || active.pic || "",
          xnm: !!active.xnm || !!active.vodId,
          lineName: active.lineName || "",
          total: active.episodes?.length || 0,
        },
      },
    });
  }

  const historyRows = useMemo(
    () =>
      Object.entries(history)
        .map(([id, r]) => ({
          ...r,
          id,
          title: r.meta?.title || r.title || "未知影片",
          art: r.meta?.art || r.art || "",
          lineName: r.meta?.lineName || r.lineName || "",
        }))
        .sort((a, b) => (b.date || 0) - (a.date || 0)),
    [history],
  );

  /* ------------------------- 片库导入 ------------------------- */
  async function refreshFeed(url) {
    working(true);
    try {
      const res = await fetch(source(url), {
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!res.ok) throw Error("HTTP " + res.status);
      const text = await res.text();
      if (text.length > 2000000) throw Error("列表过大");
      const items = parseList(text);
      insert(items);
      subscribe(url);
      message.success(`已导入 ${items.length} 项`);
    } catch (e) {
      error(e.message);
      message.error("订阅加载失败，请检查地址和跨域设置");
    } finally {
      working(false);
    }
  }

  function insert(items) {
    store([...new Map([...imports, ...items].map((x) => [x.id, x])).values()]);
    add(false);
    setRoute("home");
  }

  function remove(x) {
    if (x.local && x.episodes?.[0]?.url) URL.revokeObjectURL(x.episodes[0].url);
    load(files.filter((v) => v !== x));
    store(imports.filter((v) => v !== x));
    star(stars.filter((i) => i !== x.id));
    const nextCounts = { ...counts };
    delete nextCounts[x.id];
    count(nextCounts);
    const copy = { ...history };
    delete copy[x.id];
    update(copy);
  }

  const selectFiles = (file, batch) => {
    if (file === batch[0]) {
      const items = batch.map((f) => ({
        id: `local:${f.name}:${f.size}:${f.lastModified}`,
        local: true,
        title: f.name,
        genre: "本地",
        episodes: [{ name: "本地视频", url: URL.createObjectURL(f) }],
      }));
      const next = new Map(files.map((x) => [x.id, x]));
      for (const x of items) {
        const old = next.get(x.id);
        if (old) URL.revokeObjectURL(old.episodes[0].url);
        next.set(x.id, x);
      }
      load([...next.values()]);
      add(false);
      setRoute("home");
    }
    return Upload.LIST_IGNORE;
  };

  const importList = async (f) => {
    try {
      if (f.size > 2000000) throw Error("列表过大");
      insert(parseList(await f.text()));
      message.success("节目已导入");
    } catch (e) {
      error(e.message);
    }
    return Upload.LIST_IGNORE;
  };

  /* ------------------------- 排行/收藏 ------------------------- */
  function scoreOf(x) {
    const v = counts[x.id];
    if (!v) return 0;
    if (period === "总排行") return v.total || 0;
    if (period === "本周热播") return v.monday === monday ? v.week || 0 : 0;
    return v.month === month ? v.monthly || 0 : 0;
  }

  const scoredRows = useMemo(
    () =>
      indexAll
        .map((x) => ({ x, s: scoreOf(x) }))
        .filter((v) => v.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 50)
        .map((v) => v.x),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [indexAll, counts, period],
  );

  const rankingRows = scoredRows.length ? scoredRows : indexAll.slice(0, 24);
  const rankFallback = !scoredRows.length;

  const favorites = stars.map((id) => itemById.get(id) || starCards[id]).filter(Boolean);

  const showSearch = route !== "me";
  const showSearchHeader = desktop && showSearch;
  const mobileSearch =
    !desktop && showSearch && route !== "search" ? (
      <button className="xnm-searchbtn" type="button" aria-label="搜索影片" onClick={() => openSearch()}>
        <SearchOutlined />
        <span>请输入关键字</span>
      </button>
    ) : null;
  const showTab = route === "home" || route === "rank" || route === "me";

  /* 播放器内嵌在详情页顶部；非详情页（下载/本地）仍走全屏覆盖层 */
  const playerNode = active ? (
    <Player
      key={active.id}
      item={active}
      record={history[active.id]}
      save={save}
      close={closePlayer}
      onLine={switchLine}
      onIndex={setPlayingIndex}
      onResolveEpisode={active.request ? (index) => startPlay(index) : undefined}
      onExhausted={active.request ? exhausted : undefined}
      onPlaying={active.request ? playing : undefined}
      lines={active.lineNames || []}
      lineName={active.lineName || ""}
    />
  ) : null;
  /* 非详情页（本地文件 / 下载）播放时，播放器以覆盖层形式出现 */
  const overlayPlayer = active && !active.vodId && !active.xnm && route !== "detail" ? playerNode : null;

  return (
    <div
      className={"xnm-app" + (showTab ? "" : " no-tab") + (showSearchHeader ? " has-search-header" : "")}
    >
      <a className="xnm-skip" href="#main">
        跳到主要内容
      </a>
      <aside
        className="xnm-side"
        onClickCapture={() => sideIndicator.current?.classList.add("can-slide")}
      >
        {desktop && <span ref={sideIndicator} className="xnm-side-indicator" aria-hidden="true" />}
        <header className="xnm-head">
          <div className="xnm-head-row">
            <span className="xnm-brand">
              <img className="xnm-logo" src="/media/qingju.svg" alt="" />
              青橘
            </span>
            {showTab && mobileSearch}
          </div>
          <div className={"xnm-cats" + (route === "home" ? "" : " home-hidden")}>
            {GENRES.map((g) => (
              <button
                key={g}
                type="button"
                className={"xnm-cat" + (route === "home" && genre === g ? " on" : "")}
                onClick={() => openGenre(g)}
              >
                {g}
              </button>
            ))}
          </div>
        </header>
        <TabBar
          showHome={!desktop}
          active={
            route === "me" || ["history", "favorites", "downloads"].includes(route)
              ? "me"
              : route === "rank"
                ? "rank"
                : route === "home"
                  ? "home"
                  : ""
          }
          onChange={nav}
        />
        {DesktopUpdate ? (
          <Suspense fallback={null}>
            <DesktopUpdate
              version={APP_VERSION}
              playing={!!active || !!resolving || pendingEp != null}
            />
          </Suspense>
        ) : (
          <button type="button" className="xnm-side-version" onClick={() => setShowUpdate(true)}>
            <CloudDownloadOutlined />
            <span>版本更新</span>
            <b>v{APP_VERSION}</b>
          </button>
        )}
      </aside>

      {(showSearchHeader || route === "detail") && (
        <header className={desktop ? "xnm-topbar" : "search-top detail-mobile-header"}>
          {(route === "search" || route === "detail") && (
            <button
              className={route === "detail" ? "xnm-iconbtn detail-return" : "xnm-iconbtn"}
              type="button"
              aria-label={route === "detail" ? "返回上一页" : "返回"}
              title="返回上一页"
              onClick={returnFromHeader}
            >
              <LeftOutlined />
            </button>
          )}
          {desktop ? (
            <DesktopSearch
              key={route === "search" ? `search:${searchInit}` : `${route}:${genre}`}
              className="xnm-topsearch"
              initial={route === "search" ? searchInit : ""}
              onSearch={openSearch}
            />
          ) : (
            mobileSearch
          )}
        </header>
      )}

      <main className="xnm-main" id="main">
        <Suspense
          fallback={
            <div className="page-loading" aria-busy="true">
              <span className="spinner" />
            </div>
          }
        >
          {!DesktopUpdate || desktopUpdateReady ? (
            <>
              {route === "home" ? <Browse genre={genre} onOpen={openItem} onGenre={openGenre} /> : null}

              {route === "rank" ? (
                <RankingPage
                  period={period}
                  onPeriod={setPeriod}
                  rows={rankingRows}
                  onOpen={openItem}
                  onHome={() => nav("home")}
                  fallback={rankFallback}
                />
              ) : null}

              {route === "me" ? (
                <ProfilePage
                  name={account()?.name}
                  historyCount={historyRows.length}
                  latest={historyRows[0]}
                  starCount={stars.length}
                  downloadCount={0}
                  onNav={(k) => go(k, "me")}
                  onSettings={() => setShowSettings(true)}
                />
              ) : null}

              {route === "search" || backTo === "search" ? (
                <div style={{ display: route === "search" ? "block" : "none" }}>
                  <SearchPage
                    key={`${searchRun}:${searchInit}`}
                    desktop={desktop}
                    onSearch={openSearch}
                    initial={searchInit}
                    onBack={returnFromHeader}
                    onOpen={openDetail}
                  />
                </div>
              ) : null}

              {route === "detail" && detailState ? (
                <DetailPage
                  card={detailState.card}
                  view={detailState.view}
                  loading={!!detailState.loading}
                  error={detailState.error}
                  onRetry={() => detailState.card && openDetail(detailState.card)}
                  onPlay={(i) => startPlay(i)}
                  onStop={closePlayer}
                  line={detailState.line || detailState.view?.lineNames?.[0] || ""}
                  onLine={switchLine}
                  playingIndex={playingIndex}
                  liked={stars.includes(detailState.card?.id)}
                  onFav={() => toggleStar(detailState.card)}
                  record={history[detailState.card?.id]}
                  playing={!!active && active.id === detailState.card?.id}
                  resolving={resolving}
                  player={active && active.id === detailState.card?.id ? playerNode : null}
                />
              ) : null}

              {route === "history" ? (
                <HistoryPage
                  search={mobileSearch}
                  rows={historyRows}
                  onOpen={resumeHistory}
                  onDelete={(id) => {
                    const copy = { ...history };
                    delete copy[id];
                    update(copy);
                  }}
                  onClear={() => update({})}
                  onBack={() => go(backTo)}
                  onHome={() => nav("home")}
                />
              ) : null}

              {route === "favorites" ? (
                <div className="page-pad">
                  <header className="search-top">
                    <button
                      className="xnm-iconbtn"
                      type="button"
                      onClick={() => go(backTo)}
                      aria-label="返回"
                    >
                      ←
                    </button>
                    <h1 style={{ flex: 1, fontSize: 17, fontWeight: 600, margin: 0 }}>我的收藏</h1>
                    <span style={{ fontSize: 12, color: "#9aa0a6" }}>{favorites.length} 部</span>
                    {mobileSearch}
                  </header>
                  {favorites.length ? (
                    <div className="xnm-grid" style={{ marginTop: 12 }}>
                      {favorites.map((x) => (
                        <Poster key={x.id} item={x} onClick={() => openItem(x)} />
                      ))}
                    </div>
                  ) : (
                    <div className="legacy-note empty-cta" style={{ marginTop: 16 }}>
                      <div>还没有收藏，在详情页点击「收藏」即可加入。</div>
                      <Button type="primary" onClick={() => nav("home")}>
                        去首页看看
                      </Button>
                    </div>
                  )}
                </div>
              ) : null}

              {route === "downloads" ? (
                <div className="page-pad">
                  <header className="search-top">
                    <button
                      className="xnm-iconbtn"
                      type="button"
                      onClick={() => go(backTo)}
                      aria-label="返回"
                    >
                      ←
                    </button>
                    <h1 style={{ flex: 1, fontSize: 17, fontWeight: 600, margin: 0 }}>我的下载</h1>
                    {mobileSearch}
                  </header>
                  <div style={{ marginTop: 12 }}>
                    <Downloads
                      play={(x) => {
                        play(x);
                        window.scrollTo(0, 0);
                      }}
                    />
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <div className="page-loading" aria-busy="true">
              <span className="spinner" />
            </div>
          )}
        </Suspense>
      </main>

      <IcpFooter />

      <Modal open={adding} onCancel={() => add(false)} title="添加到片库" destroyOnHidden footer={null}>
        <Form
          layout="vertical"
          onFinish={({ title, url, mode, backup }) => {
            try {
              const link = source(url);
              if (mode === "订阅") {
                refreshFeed(link);
                return;
              }
              insert(
                parseList(
                  JSON.stringify([
                    {
                      title: title || link,
                      url: link,
                      sources: backup
                        ? [
                            { name: "主线路", url: link },
                            { name: "备用线路", url: source(backup) },
                          ]
                        : undefined,
                    },
                  ]),
                ),
              );
            } catch (e) {
              error(e.message);
            }
          }}
        >
          <Form.Item name="mode" initialValue="点播">
            <Segmented options={["点播", "订阅"]} />
          </Form.Item>
          <Form.Item name="title" label="影片名称">
            <Input placeholder="可选" />
          </Form.Item>
          <Form.Item name="url" label="播放地址" rules={[{ required: true, message: "请填写播放地址" }]}>
            <Input placeholder="MP4 / M3U8 或 JSON / M3U 订阅地址" />
          </Form.Item>
          <Form.Item noStyle dependencies={["mode"]}>
            {({ getFieldValue }) =>
              getFieldValue("mode") !== "订阅" ? (
                <Form.Item name="backup" label="备用线路">
                  <Input placeholder="可选，主线路失败时自动切换" />
                </Form.Item>
              ) : null
            }
          </Form.Item>
          <Form.Item>
            <Button loading={busy} block htmlType="submit" type="primary">
              保存地址
            </Button>
          </Form.Item>
        </Form>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <Upload showUploadList={false} multiple accept="video/*" beforeUpload={selectFiles}>
            <Button icon={<FolderOpenOutlined />}>打开本地视频</Button>
          </Upload>
          <Upload showUploadList={false} accept=".json,.m3u" beforeUpload={importList}>
            <Button icon={<UploadOutlined />}>导入 JSON / M3U</Button>
          </Upload>
        </div>
        <Paragraph type="secondary" style={{ marginTop: 20 }}>
          本地视频仅本次打开。链接与记录保存在当前设备。
        </Paragraph>
        {err ? <Alert type="error" title={err} /> : null}
      </Modal>

      <Modal open={showSettings} onCancel={() => setShowSettings(false)} title="设置" footer={null}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <label style={{ display: "flex", justifyContent: "space-between" }}>
            <span>自动连播下一集</span>
            <Switch
              defaultChecked={localStorage.getItem("xnm.v1.autonext") !== "false"}
              onChange={(v) => localStorage.setItem("xnm.v1.autonext", v ? "true" : "false")}
            />
          </label>
          <label style={{ display: "flex", justifyContent: "space-between" }}>
            <span>记忆播放进度</span>
            <Switch
              defaultChecked={localStorage.getItem("xnm.v1.resume") !== "false"}
              onChange={(v) => localStorage.setItem("xnm.v1.resume", v ? "true" : "false")}
            />
          </label>
          <div style={{ display: "flex", gap: 10 }}>
            <Button
              danger
              onClick={() =>
                modal.confirm({
                  title: "清空观看历史？",
                  content: "清空后无法恢复，所有观看记录与进度都会被删除。",
                  okText: "清空",
                  cancelText: "取消",
                  okButtonProps: { danger: true },
                  onOk: () => {
                    update({});
                    message.success("观看历史已清空");
                    setShowSettings(false);
                  },
                })
              }
            >
              清空观看历史
            </Button>
            <Button
              danger
              onClick={() =>
                modal.confirm({
                  title: "清空搜索历史？",
                  content: "清空后无法恢复。",
                  okText: "清空",
                  cancelText: "取消",
                  okButtonProps: { danger: true },
                  onOk: () => {
                    clearSearches();
                    message.success("搜索历史已清空");
                  },
                })
              }
            >
              清空搜索历史
            </Button>
          </div>
          <Paragraph type="secondary" style={{ margin: 0 }}>
            {`版本 ${APP_VERSION} 无广告版 · 备案号 蜀ICP备2023033701号`}
          </Paragraph>
        </div>
      </Modal>

      {!DesktopUpdate && (
        <Modal open={showUpdate} onCancel={() => setShowUpdate(false)} title="版本更新" footer={null}>
          <div className="xnm-update">
            <div className="xnm-update-row">
              <span>当前版本</span>
              <b>v{APP_VERSION}（无广告版）</b>
            </div>
            <Paragraph type="secondary" style={{ margin: 0 }}>
              请在项目发行页核对版本号。安装桌面新版前，请先退出青橘放映室。
            </Paragraph>
          </div>
        </Modal>
      )}

      {overlayPlayer ? <div className="xp-overlay">{overlayPlayer}</div> : null}
    </div>
  );
}
