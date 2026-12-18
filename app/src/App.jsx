import React, { useState } from "react";
import {
  App as AntApp,
  Layout,
  Menu,
  Typography,
  Input,
  Button,
  Flex,
  Space,
  Card,
  Tag,
  Segmented,
  Row,
  Col,
  Progress,
  Empty,
  Modal,
  Form,
  Upload,
  Alert,
  Image,
  Grid,
  Avatar,
} from "antd";
import {
  PlayCircleFilled,
  HeartFilled,
  HeartOutlined,
  HomeOutlined,
  TrophyOutlined,
  UserOutlined,
  DownloadOutlined,
  DesktopOutlined,
  HistoryOutlined,
  FolderOpenOutlined,
  SearchOutlined,
  PlusOutlined,
  DeleteOutlined,
  VideoCameraOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import Community from "./Community";
import { account, request, mediaKey } from "./sync";
import { searchPrograms, splitSearch } from "./search";
import Browse from "./Browse";
import programs from "./programs.json";
import classics from "./classics.json";
import xianni from "./xianni.json";
import zhetian from "./zhetian.json";
import Downloads from "./Downloads";
import {
  channels,
  films,
  catalog,
  clock,
  persistent,
  parseList,
  source,
} from "./library";
import Player from "./Player";
const { Title, Text, Paragraph, Link } = Typography;
const sections = [
  "首页",
  "我的收藏",
  "播放历史",
  "我的片库",
  "排行榜",
  "我的",
  "我的下载",
  "直播",
];
const icons = [
  <HomeOutlined />,
  <HeartOutlined />,
  <HistoryOutlined />,
  <FolderOpenOutlined />,
  <TrophyOutlined />,
  <UserOutlined />,
  <DownloadOutlined />,
  <DesktopOutlined />,
];
export default function App() {
  const { message } = AntApp.useApp(),
    screen = Grid.useBreakpoint(),
    mobile = !screen.lg;
  const [page, go] = useState(0),
    [query, search] = useState(""),
    [period, periodChange] = useState("本周热播"),
    [counts, count] = persistent("views", {}),
    [genre, filter] = useState("全部"),
    [active, play] = useState(null),
    [adding, add] = useState(false),
    [err, error] = useState("");
  const [imports, store] = persistent("library", []),
    [stars, star] = persistent("stars", []),
    [history, update] = persistent("history", {}),
    [files, load] = useState([]);
  const [sub, subscribe] = persistent("subscription", "");
  const [busy, working] = useState(false);
  const [detail, setDetail] = useState(null);
  const [searchHits, setSearchHits] = useState([]);
  const [searchNote, setSearchNote] = useState("");
  const all = [
    ...programs.slice(0, 3),
    ...files,
    ...imports,
    ...classics,
    xianni,
    zhetian,
    ...catalog,
    ...films,
    ...channels,
    ...programs.slice(3),
  ];
  React.useEffect(() => {
    window.xnmBack = () => {
      const modal = [
        ...document.querySelectorAll(".ant-modal-close,.ant-drawer-close"),
      ]
        .reverse()
        .find((e) => e.offsetWidth);
      if (modal) modal.click();
      else if (active || adding) close();
      else if (query || genre !== "全部") nav(page);
      else if (page) nav(0);
      else return false;
      return true;
    };
    return () => {
      delete window.xnmBack;
    };
  });
  async function refreshFeed(url) {
    working(true);
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(source(url), {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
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
      clearTimeout(timer);
    }
  }
  const now = new Date(),
    monday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - ((now.getDay() + 6) % 7),
    ).getTime(),
    month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const [shared, setShared] = useState(false),
    [remoteScores, rankings] = useState({});
  React.useEffect(() => {
    if (page !== 4 || !shared || !account()) return;
    let cancelled = false;
    const day =
      period === "总排行"
        ? "1970-01-01"
        : new Date(
            (period === "本周热播" ? monday : month) -
              new Date().getTimezoneOffset() * 60000,
          )
            .toISOString()
            .slice(0, 10);
    request({ op: "views", day })
      .then((data) => {
        if (!cancelled) rankings(data.scores);
      })
      .catch((e) => {
        if (!cancelled) {
          message.error(e.message);
          setShared(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [page, shared, period]);
  function score(id) {
    if (shared && account()) return remoteScores[mediaKey(id)] || 0;
    const v = counts[id];
    if (!v) return 0;
    return period === "总排行"
      ? v.total
      : period === "本周热播"
        ? v.monday === monday
          ? v.week
          : 0
        : v.month === month
          ? v.monthly
          : 0;
  }
  const recorded = React.useRef(false);
  const [liveState, setLiveState] = React.useState({});
  function lineToEpisodes(d, name) {
    const line = d.lines[name] || { episodes: [] };
    return (line.episodes || []).map((e, i) => {
      const plain = /^https?:\/\//.test(e.url);
      return {
        name: e.name || `第${i + 1}集`,
        url: plain ? e.url : "",
        token: e.url,
        code: line.code,
        parseApi: line.parseApi,
        secret: line.secret,
        sources: plain ? [{ name: `小柠檬·${name}`, url: e.url }] : [],
      };
    });
  }
  function buildLiveItem(x, d, lineName) {
    const names = Object.keys(d.lines || {});
    const line = d.lines[lineName] || {};
    const episodes = lineToEpisodes(d, lineName);
    return {
      ...x,
      id: x.id,
      genre: x.genre || "影视",
      provider: "小柠檬",
      desc: d.content || "",
      art: d.art || x.art,
      episodes,
      lineName,
      lineNames: names,
      lineCode: line.code,
      parseApi: line.parseApi,
      lineSecret: !!line.secret,
      playable: episodes.some((e) => e.url),
    };
  }
  async function resolveEpisodeUrl(ep, item) {
    if (/^https?:\/\//.test(ep.url || "")) return ep.url;
    const token = ep.token || ep.url || "";
    if (!token) throw new Error("缺少原版播放令牌");
    const params = new URLSearchParams({
      token,
      code: ep.code || item.lineCode || "",
      api: ep.parseApi || item.parseApi || "",
      secret: (ep.secret ?? item.lineSecret) ? "1" : "0",
    });
    const r = await fetch("/api/resolve?" + params.toString());
    if (!r.ok) {
      let msg = "解析失败";
      try {
        const j = await r.json();
        if (j.error) msg = j.error;
      } catch {}
      throw new Error(msg);
    }
    const j = await r.json();
    if (!j.url) throw new Error("解析结果缺少地址");
    return j.url;
  }
  async function prepareItem(x, d, lineName, index = 0) {
    const item = buildLiveItem(x, d, lineName);
    if (!item.episodes.length) throw new Error("该线路没有可播剧集");
    const idx = Math.max(0, Math.min(index, item.episodes.length - 1));
    const ep = item.episodes[idx];
    if (!/^https?:\/\//.test(ep.url || "")) {
      message.loading({
        content: `正在解析《${item.title}》${lineName} · ${ep.name}…`,
        key: "resolve",
        duration: 0,
      });
      try {
        const url = await resolveEpisodeUrl(ep, item);
        item.episodes[idx] = {
          ...ep,
          url,
          sources: [{ name: `小柠檬·${lineName}`, url }],
        };
        item.playable = true;
        message.success({
          content: `《${item.title}》${lineName} 解析成功`,
          key: "resolve",
          duration: 1.5,
        });
      } catch (e) {
        message.error({
          content: `解析失败：${e.message || e}`,
          key: "resolve",
          duration: 3,
        });
        throw e;
      }
    }
    item.startIndex = idx;
    return item;
  }
  function openLive(x) {
    const cache = liveState[x.id];
    if (cache?.detail) {
      const lineName = cache.lineName || Object.keys(cache.detail.lines || {})[0];
      prepareItem(x, cache.detail, lineName, 0)
        .then((item) => play(item))
        .catch(() => {});
      return;
    }
    message.loading({ content: `正在拉取《${x.title}》线路…`, key: "live" });
    fetch("/api/detail?id=" + encodeURIComponent(x.vodId))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("详情失败"))))
      .then(async (d) => {
        const names = Object.keys(d.lines || {});
        if (!names.length) throw new Error("该片暂无可播线路");
        let item = null,
          pick = null,
          lastErr = null;
        for (const n of names) {
          try {
            item = await prepareItem(x, d, n, 0);
            pick = n;
            break;
          } catch (e) {
            lastErr = e;
          }
        }
        if (!item) throw lastErr || new Error("该片暂无可用播放源");
        setLiveState((s) => ({ ...s, [x.id]: { detail: d, lineName: pick } }));
        message.success({
          content: `《${d.title}》· ${pick} · ${item.episodes.length} 集`,
          key: "live",
        });
        play(item);
      })
      .catch((e) => message.error({ content: String(e.message || e), key: "live" }));
  }
  async function switchLine(x, name, index = 0) {
    const cache = liveState[x.id];
    if (!cache?.detail) return;
    try {
      const item = await prepareItem(x, cache.detail, name, index);
      setLiveState((s) => ({ ...s, [x.id]: { ...cache, lineName: name } }));
      play(item);
    } catch (e) {
      message.error({ content: `线路切换失败：${e.message || e}`, key: "resolve" });
    }
  }
  async function switchEpisode(x, index) {
    const cache = liveState[x.id];
    if (!cache?.detail) return;
    const lineName = x.lineName || cache.lineName;
    try {
      const item = await prepareItem(x, cache.detail, lineName, index);
      setLiveState((s) => ({ ...s, [x.id]: { ...cache, lineName } }));
      play(item);
    } catch (e) {
      message.error({ content: `选集解析失败：${e.message || e}`, key: "resolve" });
    }
  }
  function openItem(x) {
    if (x.link) {
      setDetail(x);
      return;
    }
    if (x.xnm && x.vodId) {
      openLive(x);
      return;
    }
    recorded.current = false;
    const { episode } = splitSearch(query);
    const selected = episode
      ? x.episodes.findIndex(
          (e) =>
            Number(e.name.match(/^(?:第)?0*(\d+)(?:集|话|期|$)/)?.[1]) ===
            episode,
        )
      : -1;
    if (episode && selected < 0 && x.episodes.length > 1)
      message.info(`片单中没有第 ${episode} 集，已打开选集页`);
    play(selected < 0 ? x : { ...x, startIndex: selected });
  }
  React.useEffect(() => {
    const term = query.trim();
    if (!term) {
      setSearchHits([]);
      setSearchNote("");
      return;
    }
    let alive = true;
    const started = Date.now();
    fetch("/api/search?q=" + encodeURIComponent(term))
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((data) => {
        if (!alive) return;
        setSearchHits((data.items || []).slice(0, 60));
        setSearchNote(data.total ? `原版共 ${data.total} 条` : "");
      })
      .catch(() => {
        if (!alive) return;
        setSearchHits([]);
        setSearchNote("原版接口异常");
      });
    return () => {
      alive = false;
    };
  }, [query]);
  const local = all.filter((x) => (genre === "全部" || genre === x.genre));
  const matched = page
    ? local.filter(
        (x) =>
          [
            true,
            stars.includes(x.id),
            !!history[x.id],
            !!x.local || imports.includes(x),
            score(x.id) > 0,
            !!history[x.id],
            false,
            x.live,
          ][page] &&
          [x.title, x.en, x.genre]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      )
    : searchPrograms(local, query);
  const visible = searchHits.length
    ? [
        ...searchHits.filter((x) => !matched.some((y) => y.id === x.id)),
        ...matched,
      ]
    : matched;
  if (page === 4) visible.sort((a, b) => score(b.id) - score(a.id));
  if (page === 2 || page === 5)
    visible.sort((a, b) => history[b.id].date - history[a.id].date);
  function nav(i) {
    go(i);
    search("");
    filter("全部");
    window.scrollTo(0, 0);
  }
  function close() {
    if (active?.offline) URL.revokeObjectURL(active.episodes[0].url);
    play(null);
    add(false);
    error("");
  }
  function toggle(x) {
    star(
      stars.includes(x.id) ? stars.filter((i) => i !== x.id) : [x.id, ...stars],
    );
  }
  function fav(x) {
    const liked = stars.includes(x.id);
    return (
      <Button
        size="small"
        shape="circle"
        aria-label={liked ? "取消收藏" : "收藏"}
        type={liked ? "primary" : "text"}
        icon={liked ? <HeartFilled /> : <HeartOutlined />}
        onClick={() => toggle(x)}
      />
    );
  }
  function save(r) {
    if (!recorded.current && r.time > 0) {
      recorded.current = true;
      if (account() && !active.local && !active.offline)
        request({ op: "watch", id: mediaKey(active.id) }).catch(() => {});
      const old = counts[active.id];
      count({
        ...counts,
        [active.id]: {
          monday,
          month,
          total: (old?.total || 0) + 1,
          week: old?.monday === monday ? old.week + 1 : 1,
          monthly: old?.month === month ? old.monthly + 1 : 1,
        },
      });
    }
    update({ ...history, [active.id]: { ...r, date: Date.now() } });
  }
  function insert(items) {
    store([...new Map([...imports, ...items].map((x) => [x.id, x])).values()]);
    nav(3);
    close();
  }
  function remove(x) {
    if (page === 3) {
      if (x.local) URL.revokeObjectURL(x.episodes[0].url);
      load(files.filter((v) => v !== x));
      store(imports.filter((v) => v !== x));
      star(stars.filter((i) => i !== x.id));
    }
    const nextCounts = { ...counts };
    delete nextCounts[x.id];
    count(nextCounts);
    const copy = { ...history };
    delete copy[x.id];
    update(copy);
  }
  const front = !page && !query && genre === "全部";
  const navigation = (
    <Menu
      mode="horizontal"
      selectable
      selectedKeys={[String(page === 0 || page === 7 || page === 4 ? page : 5)]}
      onClick={({ key }) => nav(Number(key))}
      items={[0, 4, 5].map((i) => ({
        label: mobile ? (
          <Flex
            vertical
            align="center"
            gap={2}
            style={{ lineHeight: "18px", padding: "6px 0", fontSize: 12 }}
          >
            {icons[i]}
            {sections[i]}
          </Flex>
        ) : (
          sections[i]
        ),
        icon: mobile ? null : icons[i],
        style: mobile ? { width: "32%", padding: "0 3px" } : undefined,
        key: String(i),
      }))}
      style={{
        flex: 1,
        minWidth: 0,
        justifyContent: mobile ? "center" : "start",
        lineHeight: "48px",
        border: 0,
      }}
    />
  );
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
      nav(3);
      close();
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
  return (
    <Layout
      style={{
        minHeight: "100vh",
        background:
          "linear-gradient(180deg,transparent,#f8f9f8) top / 100% 168px no-repeat,linear-gradient(117deg,#dcffdc,#e4f3fa) top / 100% 168px no-repeat,#f8f9f8",
      }}
    >
      <Layout.Header
        style={{
          height: "auto",
          padding: mobile ? "16px 4% 0" : "18px 5% 4px",
          background: "transparent",
          lineHeight: "normal",
        }}
      >
        <Flex align="center" gap={mobile ? 2 : 18}>
          {!mobile && (
            <>
              <Space>
                <Avatar
                  style={{ background: "#34543f", color: "#bcff69" }}
                  icon={<PlayCircleFilled />}
                />
                <Title level={4} style={{ margin: 0 }}>
                  柠檬放映室
                </Title>
              </Space>
              {navigation}
            </>
          )}
          <Input
            size="large"
            type="search"
            prefix={<SearchOutlined />}
            placeholder="搜索片名、拼音或集数"
            value={query}
            allowClear
            onChange={(e) => {
              if (page) go(0);
              filter("全部");
              window.scrollTo(0, 0);
              search(e.target.value);
            }}
            style={{
              width: mobile ? "100%" : 360,
              borderRadius: 30,
              border: 0,
              background: "#ffffffba",
            }}
          />
          <Button
            type="text"
            shape="circle"
            size="large"
            aria-label="打开下载"
            icon={<DownloadOutlined />}
            onClick={() => nav(6)}
          />
          <Button
            type="text"
            shape="circle"
            size="large"
            aria-label="打开历史"
            icon={<HistoryOutlined />}
            onClick={() => nav(2)}
          />
          <Button
            type={mobile ? "text" : "primary"}
            size="large"
            aria-label="添加"
            icon={<PlusOutlined />}
            onClick={() => add(true)}
          >
            {!mobile && "添加"}
          </Button>
        </Flex>
      </Layout.Header>
      <Layout.Content
        style={{
          width: mobile ? "92%" : "90%",
          maxWidth: 1600,
          margin: "4px auto",
          paddingBottom: mobile ? 74 : 0,
        }}
      >
        {page > 0 && page !== 4 && page !== 7 && (
          <Card>
            <Flex align="center" gap={12} wrap>
              <Avatar icon={<UserOutlined />} />
              <Text strong>{account()?.name || "本地用户"}</Text>
              <Community insert={insert} />
              {[5, 1, 2, 3, 6].map((i) => (
                <Button
                  key={i}
                  type={page === i ? "primary" : "default"}
                  icon={icons[i]}
                  onClick={() => nav(i)}
                >
                  {sections[i]}
                </Button>
              ))}
            </Flex>
          </Card>
        )}
        {!page ? (
          <Browse
            {...{
              all: [
                ...searchHits.filter((x) => !all.some((y) => y.id === x.id)),
                ...all,
              ],
              genre,
              filter,
              query,
              search,
              openItem,
              fav,
              add,
            }}
          />
        ) : (
          <>
            <Flex
              align="center"
              wrap
              gap={18}
              style={{ margin: "28px 0 18px" }}
            >
              <Title level={4} style={{ margin: 0 }}>
                {query
                  ? "搜索结果"
                  : page === 5
                    ? "继续观看"
                    : page === 4
                      ? shared && account()
                        ? "共享播放排行"
                        : "本机播放排行"
                      : page
                        ? sections[page]
                        : "全部影片"}
              </Title>
              {query && searchNote && <Tag color="green">{searchNote}</Tag>}
              {page === 4 && account() && (
                <Segmented
                  value={shared ? "共享" : "本机"}
                  options={["本机", "共享"]}
                  onChange={(v) => setShared(v === "共享")}
                />
              )}
              {page === 4 && (
                <Segmented
                  options={["本周热播", "本月热播", "总排行"]}
                  value={period}
                  onChange={periodChange}
                />
              )}
              {!page && (
                <Segmented
                  options={["全部", ...new Set(all.map((x) => x.genre))]}
                  value={genre}
                  onChange={filter}
                  style={{ maxWidth: "100%", overflowX: "auto" }}
                />
              )}
            </Flex>
            {page === 6 && <Downloads play={openItem} />}
            {page === 3 && sub && (
              <Space wrap style={{ marginBottom: 16 }}>
                <Button loading={busy} onClick={() => refreshFeed(sub)}>
                  刷新订阅
                </Button>
                <Button onClick={() => subscribe("")}>忘记订阅地址</Button>
              </Space>
            )}
            <Row gutter={[16, 20]}>
              {visible.map((x, rank) => {
                const r = history[x.id];
                return (
                  <Col xs={12} md={8} xxl={6} key={x.id}>
                    <Card
                      hoverable
                      styles={{ body: { padding: mobile ? 10 : 16 } }}
                      cover={
                        <Button
                          type="text"
                          aria-label={(x.link ? "查看 " : "播放 ") + x.title}
                          onClick={() => openItem(x)}
                          style={{
                            height: CSS.supports("aspect-ratio: 1")
                              ? "auto"
                              : "25vw",
                            aspectRatio: "16/9",
                            width: "100%",
                            overflow: "hidden",
                            padding: 0,
                            border: 0,
                            borderRadius: "14px 14px 0 0",
                          }}
                        >
                          {x.art ? (
                            <Image
                              preview={false}
                              src={x.art}
                              alt=""
                              width="100%"
                              styles={{
                                image: {
                                  objectFit: "cover",
                                  aspectRatio: "16/9",
                                  transform: "scale(1.22)",
                                },
                              }}
                            />
                          ) : (
                            <VideoCameraOutlined style={{ fontSize: 40 }} />
                          )}
                        </Button>
                      }
                    >
                      {page === 4 && (
                        <Tag color="lime">
                          #{rank + 1} · 播放 {score(x.id)} 次
                        </Tag>
                      )}
                      <Flex align="center" justify="space-between" gap={4}>
                        <Text strong ellipsis={{ tooltip: x.title }}>
                          {x.title}
                        </Text>
                        <Space size={3}>
                          {fav(x)}
                          {(page === 2 || page === 3) && (
                            <Button
                              shape="circle"
                              aria-label="移除"
                              icon={<DeleteOutlined />}
                              onClick={() => remove(x)}
                            />
                          )}
                        </Space>
                      </Flex>
                      <Text
                        type="secondary"
                        ellipsis
                        style={{ width: "100%", marginTop: 6 }}
                      >
                        {r
                          ? `已看 ${clock(r.time)} · ${x.episodes[r.index]?.name || ""}`
                          : x.local
                            ? "本地文件"
                            : x.genre +
                              " · " +
                              (x.provider ||
                                x.episodes.map((e) => e.name).join(" / "))}
                      </Text>
                      {r?.duration > 0 && (
                        <Progress
                          size="small"
                          showInfo={false}
                          percent={(r.time / r.duration) * 100}
                        />
                      )}
                    </Card>
                  </Col>
                );
              })}
            </Row>
            {page !== 6 && !visible.length && (
              <Empty
                style={{ marginTop: 70 }}
                description={
                  query
                    ? "没有匹配影片"
                    : [
                        "暂无影片",
                        "点击爱心收藏喜欢的影片",
                        "播放后将在这里记录进度",
                        "添加本地视频或导入播放列表",
                        "当前时段还没有播放记录",
                        "播放后可在此继续观看",
                        "暂无缓存",
                        "请导入直播频道",
                      ][page]
                }
              />
            )}
          </>
        )}
        {front && (
          <Layout.Footer style={{ padding: "32px 0" }}>
            <Text type="secondary">
              影片及裁剪截图 © Blender Foundation · Sintel / Big Buck Bunny /
              Tears of Steel ·{" "}
              <Link
                href="https://creativecommons.org/licenses/by/3.0/"
                target="_blank"
                rel="noreferrer"
              >
                CC BY 3.0
              </Link>{" "}
              · 纪录片与截图来自{" "}
              <Link
                href="https://images.nasa.gov/"
                target="_blank"
                rel="noreferrer"
              >
                NASA
              </Link>
            </Text>
          </Layout.Footer>
        )}
      </Layout.Content>
      {mobile && (
        <Layout.Footer
          style={{
            position: "fixed",
            bottom: 0,
            left: 0,
            right: 0,
            padding: "4px 0",
            zIndex: 10,
          }}
        >
          {navigation}
        </Layout.Footer>
      )}
      <Modal
        title={detail?.title}
        open={!!detail}
        onCancel={() => setDetail(null)}
        footer={null}
      >
        {detail && (
          <Flex vertical gap={16}>
            <Space>
              <Tag>{detail.genre}</Tag>
              <Tag>{detail.provider}</Tag>
              {detail.status && <Tag>{detail.status}</Tag>}
              {fav(detail)}
            </Space>
            {detail.desc && <Paragraph>{detail.desc}</Paragraph>}
            <Text type="secondary">
              {detail.provider.endsWith("搜索")
                ? "此条仅有平台搜索入口，请在平台核对正片。"
                : "在播放平台打开，是否需要会员或登录以平台为准。"}
            </Text>
            <Button
              type="primary"
              href={detail.link}
              target={
                navigator.userAgent.includes("XNMMobile") ? "_self" : "_blank"
              }
              rel="noreferrer"
            >
              前往{detail.provider}
            </Button>
            <Text copyable={{ text: detail.link }}>复制链接</Text>
          </Flex>
        )}
      </Modal>
      {active && (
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
          close={close}
          onLine={(name, index) => switchLine(active, name, index)}
          onResolveEpisode={(index) => switchEpisode(active, index)}
        />
      )}
      <Modal
        open={adding}
        onCancel={close}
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
            <Input name="url" placeholder="MP4 / M3U8 或 JSON / M3U 订阅地址" />
          </Form.Item>
          <Form.Item noStyle dependencies={["mode"]}>
            {({ getFieldValue }) =>
              getFieldValue("mode") !== "订阅" && (
                <Form.Item name="backup" label="备用线路">
                  <Input placeholder="可选，主线路失败时自动切换" />
                </Form.Item>
              )
            }
          </Form.Item>
          <Form.Item>
            <Button loading={busy} block htmlType="submit" type="primary">
              保存地址
            </Button>
          </Form.Item>
        </Form>
        <Flex wrap gap={12}>
          <Upload
            showUploadList={false}
            multiple
            accept="video/*"
            beforeUpload={selectFiles}
          >
            <Button icon={<FolderOpenOutlined />}>打开本地视频</Button>
          </Upload>
          <Upload
            showUploadList={false}
            accept=".json,.m3u"
            beforeUpload={importList}
          >
            <Button icon={<UploadOutlined />}>导入 JSON / M3U</Button>
          </Upload>
        </Flex>
        <Paragraph type="secondary" style={{ marginTop: 20 }}>
          本地视频仅本次打开。链接与记录保存在当前设备，请勿保存含密钥的地址。
        </Paragraph>
        {err && <Alert type="error" title={err} />}
      </Modal>
    </Layout>
  );
}
