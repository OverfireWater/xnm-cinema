import React, { useEffect, useMemo, useState } from "react";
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
  PlayCircleFilled,
  DownloadOutlined,
  HistoryOutlined,
  SearchOutlined,
  FolderOpenOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import Browse, { GENRES } from "./Browse";
import { parseList, persistent, source } from "./library";
import programs from "./programs.json";
import classics from "./classics.json";
import xianni from "./xianni.json";
import zhetian from "./zhetian.json";
import { channels, films, catalog } from "./library";
import Downloads from "./Downloads";
import Player from "./Player";
import { account } from "./sync";
import {
  videoDetail as xnmDetail,
  toLines as xnmLines,
  resolvePlayUrl as xnmResolve,
} from "./xnmCrypto";
import { SectionHeader, TabBar, IcpFooter, Poster, pic } from "./ui";
import SearchPage from "./pages/SearchPage";
import DetailPage from "./pages/DetailPage";
import ProfilePage from "./pages/ProfilePage";
import HistoryPage from "./pages/HistoryPage";
import RankingPage from "./pages/RankingPage";

const { Text, Paragraph } = Typography;

const BASE = [
  ...programs,
  ...classics,
  xianni,
  zhetian,
  ...catalog,
  ...films,
  ...channels,
];

export default function App() {
  const { message } = AntApp.useApp();
  const [route, setRoute] = useState("home");
  const [backTo, setBackTo] = useState("home");
  const [genre, setGenre] = useState("首页");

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
  const [linkDetail, setLinkDetail] = useState(null);
  const [adding, add] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState("");
  const [showNotices, setShowNotices] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [period, setPeriod] = useState("本周热播");

  const [active, play] = useState(null);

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

  function nav(key) {
    setRoute(key);
    setBackTo("home");
    window.scrollTo(0, 0);
  }
  function go(key, back) {
    setBackTo(back || "home");
    setRoute(key);
    window.scrollTo(0, 0);
  }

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
              ? `更新至${vi.vod_remarks}集`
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

  function openDetail(card) {
    if (!card) return;
    if (detailState?.view && detailState.card?.id === card.id) {
      setBackTo(route === "search" ? "search" : backTo);
      setRoute("detail");
      return;
    }
    setBackTo(route === "search" ? "search" : route === "detail" ? backTo : route);
    setRoute("detail");
    window.scrollTo(0, 0);
    if (card.xnm || card.vodId) {
      const vodId = card.vodId || Number(String(card.id).replace(/\D/g, ""));
      setDetailState({ loading: true, error: "", card });
      xnmDetail(vodId)
        .then((raw) => setDetailState(buildView(card, raw)))
        .catch((e) =>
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
        sources: plain ? [{ name: lineName, url: e.url }] : [],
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
      lineCode: line.code,
      parseApi: line.parseApi,
      lineSecret: !!line.secret,
      playable: episodes.some((e) => e.url),
      startIndex: index,
    };
  }

  async function startPlay(index = 0, override) {
    const ds = detailState;
    if (!ds?.view) return;
    const lineName = override || ds.line || ds.view.lineNames[0];
    if (!lineName) {
      message.warning("该片暂无可播线路");
      return;
    }
    const item = makeItem(lineName, index);
    if (!item || !item.episodes.length) {
      message.error("该线路没有可播剧集");
      return;
    }
    const at = Math.max(0, Math.min(index, item.episodes.length - 1));
    const ep = item.episodes[at];
    if (!/^https?:\/\//.test(ep.url || "")) {
      message.loading({
        content: `正在解析 ${lineName} · ${ep.name}…`,
        key: "resolve",
        duration: 0,
      });
      try {
        const resolved = await xnmResolve({
          token: ep.token,
          code: ep.code || item.lineCode,
          api: ep.parseApi || item.parseApi,
          secret: ep.secret ?? item.lineSecret,
        });
        item.episodes[at] = {
          ...ep,
          url: resolved.url,
          hls: !!resolved.hls,
          sources: [
            {
              name: `小柠檬·${lineName}`,
              url: resolved.url,
              hls: !!resolved.hls,
            },
          ],
        };
        item.playable = true;
        message.success({
          content: `${lineName} 解析成功`,
          key: "resolve",
          duration: 1.5,
        });
      } catch (e) {
        message.error({
          content: `解析失败：${e?.message || e}`,
          key: "resolve",
          duration: 3,
        });
        return;
      }
    }
    play(item);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    if (detailState?.view && pendingEp != null) {
      const at = pendingEp.index;
      setPendingEp(null);
      startPlay(at);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailState?.view, pendingEp]);

  function switchLine(name, index = 0) {
    if (!detailState) return;
    setDetailState((s) => ({ ...s, line: name }));
    startPlay(index, name);
  }

  function closePlayer() {
    if (active?.offline && active.episodes?.[0]?.url)
      URL.revokeObjectURL(active.episodes[0].url);
    play(null);
  }

  function toggleStar(x) {
    if (!x) return;
    star(stars.includes(x.id) ? stars.filter((i) => i !== x.id) : [x.id, ...stars]);
  }

  function openItem(x) {
    if (!x) return;
    if (x.link) {
      setLinkDetail(x);
      return;
    }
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
            (String(active.id).startsWith("xnm:")
              ? Number(String(active.id).slice(4))
              : null),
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

  const favorites = stars.map((id) => itemById.get(id)).filter(Boolean);

  const isSearch = route === "search";
  const isDetail = route === "detail";
  const showTab = route === "home" || route === "rank" || route === "me";

  return (
    <div className="xnm-app" style={showTab ? undefined : { paddingBottom: 26 }}>
      {showTab ? (
        <header className="xnm-head">
          <div className="xnm-head-row">
            <span className="xnm-brand">
              <PlayCircleFilled style={{ fontSize: 18, color: "#1faa4b" }} /> 小柠檬
            </span>
            <button
              className="xnm-searchbtn"
              type="button"
              onClick={() => go("search", route)}
            >
              <SearchOutlined />
              请输入关键字
            </button>
            <button
              className="xnm-iconbtn"
              type="button"
              aria-label="下载"
              onClick={() => go("downloads", route)}
            >
              <DownloadOutlined />
            </button>
            <button
              className="xnm-iconbtn"
              type="button"
              aria-label="历史"
              onClick={() => go("history", route)}
            >
              <HistoryOutlined />
            </button>
          </div>
          {route === "home" ? (
            <div className="xnm-cats">
              {GENRES.map((g) => (
                <button
                  key={g}
                  type="button"
                  className={"xnm-cat" + (genre === g ? " on" : "")}
                  onClick={() => {
                    setGenre(g);
                    window.scrollTo(0, 0);
                  }}
                >
                  {g}
                </button>
              ))}
            </div>
          ) : null}
        </header>
      ) : null}

      <main className="xnm-main">
        {route === "home" ? (
          <Browse
            all={indexAll}
            genre={genre}
            onOpen={openItem}
            onGenre={setGenre}
            onAdd={() => add(true)}
          />
        ) : null}

        {route === "rank" ? (
          <RankingPage
            period={period}
            onPeriod={setPeriod}
            rows={rankingRows}
            onOpen={openItem}
            fallback={rankFallback}
          />
        ) : null}

        {route === "me" ? (
          <ProfilePage
            name={account()?.name}
            historyCount={historyRows.length}
            starCount={stars.length}
            downloadCount={0}
            onNav={(k) => go(k, "me")}
            onShare={() => {
              const url = `${location.origin}/`;
              if (navigator.share)
                navigator
                  .share({ title: "小柠檬", text: "来看小柠檬片库", url })
                  .catch(() => {});
              else {
                navigator.clipboard?.writeText(url);
                message.success("链接已复制");
              }
            }}
            onMessages={() => setShowNotices(true)}
            onRequest={() => setAskOpen(true)}
            onSettings={() => setShowSettings(true)}
          />
        ) : null}

        {route === "search" || backTo === "search" ? (
          <div style={{ display: route === "search" ? "block" : "none" }}>
            <SearchPage
              initial=""
              onBack={() => go(backTo)}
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
            onBack={() => go(backTo)}
            onRetry={() => detailState.card && openDetail(detailState.card)}
            onPlay={(i) => startPlay(i)}
            line={detailState.line || detailState.view?.lineNames?.[0] || ""}
            onLine={(name) => switchLine(name, 0)}
            liked={stars.includes(detailState.card?.id)}
            onFav={() => toggleStar(detailState.card)}
            record={history[detailState.card?.id]}
          />
        ) : null}

        {route === "history" ? (
          <HistoryPage
            rows={historyRows}
            onOpen={resumeHistory}
            onDelete={(id) => {
              const copy = { ...history };
              delete copy[id];
              update(copy);
            }}
            onClear={() => update({})}
            onBack={() => go(backTo)}
          />
        ) : null}

        {route === "favorites" ? (
          <div className="page-pad">
            <div className="search-top">
              <button
                className="xnm-iconbtn"
                type="button"
                onClick={() => go(backTo)}
                aria-label="返回"
              >
                ←
              </button>
              <div style={{ flex: 1, fontSize: 17, fontWeight: 600 }}>我的收藏</div>
              <span style={{ fontSize: 12, color: "#9aa0a6" }}>{favorites.length} 部</span>
            </div>
            {favorites.length ? (
              <div className="xnm-grid" style={{ marginTop: 12 }}>
                {favorites.map((x) => (
                  <Poster key={x.id} item={x} onClick={() => openItem(x)} />
                ))}
              </div>
            ) : (
              <div className="legacy-note" style={{ marginTop: 16, textAlign: "center" }}>
                还没有收藏，在详情页点击「收藏」即可加入。
              </div>
            )}
          </div>
        ) : null}

        {route === "downloads" ? (
          <div className="page-pad">
            <div className="search-top">
              <button
                className="xnm-iconbtn"
                type="button"
                onClick={() => go(backTo)}
                aria-label="返回"
              >
                ←
              </button>
              <div style={{ flex: 1, fontSize: 17, fontWeight: 600 }}>我的下载</div>
            </div>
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
      </main>

      {showTab ? (
        <TabBar
          active={route === "me" ? "me" : route === "rank" ? "rank" : "home"}
          onChange={nav}
        />
      ) : null}
      <IcpFooter />

      <Modal
        open={!!linkDetail}
        onCancel={() => setLinkDetail(null)}
        title={linkDetail?.title}
        footer={null}
      >
        {linkDetail ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Text type="secondary">此条仅有平台搜索入口，请在平台核对正片。</Text>
            <Button
              type="primary"
              href={linkDetail.link}
              target={navigator.userAgent.includes("XNMMobile") ? "_self" : "_blank"}
              rel="noreferrer"
            >
              前往{linkDetail.provider || "平台"}
            </Button>
            <Paragraph copyable={{ text: linkDetail.link }} style={{ margin: 0 }}>
              {linkDetail.link}
            </Paragraph>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={adding}
        onCancel={() => add(false)}
        title="添加到片库"
        destroyOnHidden
        footer={null}
      >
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
                      live: mode === "直播",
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
            <Segmented options={["点播", "直播", "订阅"]} />
          </Form.Item>
          <Form.Item name="title" label="影片名称">
            <Input placeholder="可选" />
          </Form.Item>
          <Form.Item
            name="url"
            label="播放地址"
            rules={[{ required: true, message: "请填写播放地址" }]}
          >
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
          <Upload
            showUploadList={false}
            multiple
            accept="video/*"
            beforeUpload={selectFiles}
          >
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

      <Modal
        open={askOpen}
        onCancel={() => setAskOpen(false)}
        title="留言求片"
        footer={null}
      >
        <Input.TextArea
          rows={4}
          maxLength={200}
          placeholder="写下你想看的片名，方便后续整理接入。"
          value={askText}
          onChange={(e) => setAskText(e.target.value)}
        />
        <Button
          type="primary"
          style={{ marginTop: 14 }}
          onClick={() => {
            const text = askText.trim();
            if (!text) return;
            try {
              const list = JSON.parse(localStorage.getItem("xnm.requests") || "[]");
              list.unshift({ text, at: Date.now() });
              localStorage.setItem("xnm.requests", JSON.stringify(list.slice(0, 50)));
            } catch {}
            setAskText("");
            setAskOpen(false);
            message.success("已记录你的求片");
          }}
        >
          提交
        </Button>
      </Modal>

      <Modal
        open={showNotices}
        onCancel={() => setShowNotices(false)}
        title="系统消息"
        footer={null}
      >
        <div className="legacy-note" style={{ lineHeight: 1.8 }}>
          · 原版接口与加密线路已接入，搜索、详情、播放均为原版数据。
          <br />· 观看记录与播放进度只保存在本机浏览器。
          <br />· 专线②（NBY）源站分段异常，原版 App 同样提示视频加载失败。
        </div>
        <Button type="primary" style={{ marginTop: 14 }} onClick={() => setShowNotices(false)}>
          知道了
        </Button>
      </Modal>

      <Modal
        open={showSettings}
        onCancel={() => setShowSettings(false)}
        title="设置"
        footer={null}
      >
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
              onClick={() => {
                update({});
                message.success("观看历史已清空");
                setShowSettings(false);
              }}
            >
              清空观看历史
            </Button>
            <Button onClick={() => localStorage.removeItem(HIST_KEY)}>清空搜索历史</Button>
          </div>
          <Paragraph type="secondary" style={{ margin: 0 }}>
            版本 2.2.1 复刻版 · 备案号 蜀ICP备2023033701号
          </Paragraph>
        </div>
      </Modal>

      {active ? (
        <Player
          key={[
            active.id,
            active.lineName || "",
            active.startIndex ?? 0,
            active.episodes?.[active.startIndex ?? 0]?.url || "",
          ].join("|")}
          item={active}
          record={history[active.id]}
          save={save}
          close={closePlayer}
          onLine={(name, i) => switchLine(name, i ?? 0)}
          onResolveEpisode={(i) => startPlay(i)}
        />
      ) : null}
    </div>
  );
}

const HIST_KEY = "xnm.v1.searchHistory";
