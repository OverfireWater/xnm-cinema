import React, { useState } from "react";
import {
  App as AntApp,
  Layout,
  Menu,
  Typography,
  Input,
  Button,
  Carousel,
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
  HistoryOutlined,
  FolderOpenOutlined,
  SearchOutlined,
  PlusOutlined,
  DeleteOutlined,
  VideoCameraOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { catalog, clock, persistent, parseList, source } from "./library";
import Player from "./Player";
const { Title, Text, Paragraph, Link } = Typography;
const sections = ["首页", "我的收藏", "播放历史", "我的片库", "排行榜", "我的"];
const icons = [
  <HomeOutlined />,
  <HeartOutlined />,
  <HistoryOutlined />,
  <FolderOpenOutlined />,
  <TrophyOutlined />,
  <UserOutlined />,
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
  const all = [...catalog, ...files, ...imports];
  const now = new Date(),
    monday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - ((now.getDay() + 6) % 7),
    ).getTime(),
    month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  function score(id) {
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
  function openItem(x) {
    recorded.current = false;
    play(x);
  }
  const visible = all.filter(
    (x) =>
      (!page ||
        [
          true,
          stars.includes(x.id),
          !!history[x.id],
          !catalog.includes(x),
          score(x.id) > 0,
          !!history[x.id],
        ][page]) &&
      (genre === "全部" || genre === x.genre) &&
      [x.title, x.en, x.genre]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (page === 4) visible.sort((a, b) => score(b.id) - score(a.id));
  if (page === 2 || page === 5)
    visible.sort((a, b) => history[b.id].date - history[a.id].date);
  function nav(i) {
    go(i);
    search("");
    filter("全部");
  }
  function close() {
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
        shape="circle"
        aria-label={liked ? "取消收藏" : "收藏"}
        type={liked ? "primary" : "default"}
        icon={liked ? <HeartFilled /> : <HeartOutlined />}
        onClick={() => toggle(x)}
      />
    );
  }
  function save(r) {
    if (!recorded.current && r.time > 0) {
      recorded.current = true;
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
      selectedKeys={[String(page === 0 || page === 4 ? page : 5)]}
      onClick={({ key }) => nav(Number(key))}
      items={[0, 4, 5].map((i) => ({
        label: sections[i],
        icon: icons[i],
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
    <Layout style={{ minHeight: "100dvh" }}>
      <Layout.Header
        style={{ height: "auto", padding: "18px 5%", lineHeight: "normal" }}
      >
        <Flex align="center" wrap gap={16} justify="space-between">
          <Space>
            <Avatar
              size={36}
              style={{ background: "#d9fa68", color: "#151914" }}
              icon={<PlayCircleFilled />}
            />
            <Title level={4} style={{ margin: 0 }}>
              柠檬放映室
            </Title>
          </Space>
          {!mobile && navigation}
          <Input
            size="large"
            type="search"
            prefix={<SearchOutlined />}
            placeholder="搜索片名或类型"
            value={query}
            allowClear
            onChange={(e) => search(e.target.value)}
            style={{ width: mobile ? "100%" : 210, order: mobile ? 3 : 0 }}
          />
          <Button
            type="primary"
            size="large"
            icon={<PlusOutlined />}
            onClick={() => add(true)}
          >
            添加
          </Button>
        </Flex>
      </Layout.Header>
      <Layout.Content
        style={{
          width: "90%",
          maxWidth: 1600,
          margin: "4px auto",
          paddingBottom: mobile ? 74 : 0,
        }}
      >
        {page > 0 && page !== 4 && (
          <Card>
            <Flex align="center" gap={12} wrap>
              <Avatar icon={<UserOutlined />} />
              <Text strong>本地用户</Text>
              {[5, 1, 2, 3].map((i) => (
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
        {front && (
          <Carousel arrows={!mobile} draggable>
            {catalog.map((x, i) => (
              <div key={x.id}>
                <Card
                  variant="borderless"
                  styles={{
                    body: {
                      padding: mobile ? "100px 24px 46px" : "5% 7%",
                      background: `linear-gradient(${mobile ? "0deg" : "90deg"}, #091211 1%, #091211be 32%,transparent 95%),url(${x.banner || x.art}) center / cover`,
                      borderRadius: 20,
                    },
                  }}
                >
                  <Flex vertical gap={12} style={{ maxWidth: 450 }}>
                    <Text style={{ color: "#d9fa68", letterSpacing: 3 }}>
                      今日精选　/　0{i + 1}
                    </Text>
                    <Title style={{ margin: 0, fontSize: mobile ? 40 : 62 }}>
                      {x.title}
                    </Title>
                    <Space wrap>
                      <Text strong>{x.en}</Text>
                      <Tag>{x.year}</Tag>
                      <Tag>{x.genre}</Tag>
                    </Space>
                    <Paragraph style={{ minHeight: 44 }}>{x.desc}</Paragraph>
                    <Space size="middle">
                      <Button
                        type="primary"
                        size="large"
                        icon={<PlayCircleFilled />}
                        onClick={() => openItem(x)}
                      >
                        立即播放
                      </Button>
                      {fav(x)}
                    </Space>
                  </Flex>
                </Card>
              </div>
            ))}
          </Carousel>
        )}
        <Flex align="center" wrap gap={18} style={{ margin: "28px 0 18px" }}>
          <Title level={4} style={{ margin: 0 }}>
            {query
              ? "搜索结果"
              : page === 5
                ? "继续观看"
                : page === 4
                  ? "本机播放排行"
                  : page
                    ? sections[page]
                    : "全部影片"}
          </Title>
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
                      aria-label={"播放 " + x.title}
                      onClick={() => openItem(x)}
                      style={{
                        height: "auto",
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
                          x.episodes.map((e) => e.name).join(" / ")}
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
        {!visible.length && (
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
                  ][page]
            }
          />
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
      {active && (
        <Player
          item={active}
          record={history[active.id]}
          save={save}
          close={close}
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
          onFinish={({ title, url }) => {
            try {
              const link = source(url);
              insert(
                parseList(
                  JSON.stringify([{ title: title || link, url: link }]),
                ),
              );
            } catch (e) {
              error(e.message);
            }
          }}
        >
          <Form.Item name="title" label="影片名称">
            <Input placeholder="可选" />
          </Form.Item>
          <Form.Item
            name="url"
            label="播放地址"
            rules={[{ required: true, message: "请填写播放地址" }]}
          >
            <Input name="url" placeholder="MP4 / M3U8 地址" />
          </Form.Item>
          <Form.Item>
            <Button block htmlType="submit" type="primary">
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
