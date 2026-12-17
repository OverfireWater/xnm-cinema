import React, { useState } from "react";
import {
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Image,
  Modal,
  Pagination,
  Row,
  Space,
  Tabs,
  Typography,
  Tag,
  Grid,
  Segmented,
} from "antd";
import { RightOutlined, VideoCameraOutlined } from "@ant-design/icons";
const { Text, Title, Paragraph } = Typography;
const genres = [
  "首页",
  "电影",
  "直播",
  "连续剧",
  "综艺",
  "动漫",
  "儿童",
  "纪录片",
  "站内播放",
];
const headings = [
  "连续剧",
  "站内播放",
  "电影",
  "综艺",
  "动漫",
  "儿童",
  "纪录片",
  "直播",
];
export default function Browse({
  all,
  genre,
  filter,
  query,
  search,
  openItem,
  fav,
  add,
}) {
  const mobile = !Grid.useBreakpoint().lg;
  const [help, showHelp] = useState(false),
    [page, go] = useState(1),
    [only, limit] = useState(false);
  React.useEffect(() => {
    go(1);
  }, [query, genre]);
  const home = genre === "全部" && !query.trim();
  const term = query.trim().toLowerCase();
  const choose = (g) => {
    search("");
    filter(g === "首页" ? "全部" : g);
    limit(false);
    go(1);
    window.scrollTo(0, 0);
  };
  const inCategory = (x, g) =>
    g === "站内播放"
      ? !x.link
      : g === "全部" || (g === "直播" ? x.live : x.genre === g);
  const matches = all.filter(
    (x) =>
      inCategory(x, genre) &&
      (!only || !x.link) &&
      [x.title, x.en, x.genre, x.provider, x.year]
        .join(" ")
        .toLowerCase()
        .includes(term),
  );
  const current = Math.min(page, Math.max(1, Math.ceil(matches.length / 30)));
  const manual = (
    <Button
      type="text"
      aria-label="用户使用手册"
      onClick={() => showHelp(true)}
      style={{
        display: "block",
        border: 0,
        padding: 0,
        width: "100%",
        height: "auto",
        overflow: "hidden",
        borderRadius: 12,
      }}
    >
      <Image
        width="100%"
        style={{ display: "block" }}
        alt="用户使用手册"
        preview={false}
        src="/media/manual.webp"
      />
    </Button>
  );
  function posters(rows, compact = false) {
    return (
      <Row gutter={mobile ? [6, 13] : [16, 22]}>
        {rows.map((x) => (
          <Col
            key={x.id}
            xs={8}
            sm={6}
            md={4}
            lg={compact ? 8 : 4}
            xxl={compact ? 8 : 3}
          >
            <Card
              variant="borderless"
              style={{ background: "transparent", boxShadow: "none" }}
              styles={{ body: { padding: 0 } }}
            >
              <Button
                type="text"
                aria-label={(x.link ? "查看 " : "播放 ") + x.title}
                onClick={() => openItem(x)}
                style={{
                  width: "100%",
                  padding: 0,
                  display: "block",
                  height: "auto",
                  position: "relative",
                  border: 0,
                  overflow: "hidden",
                  borderRadius: 9,
                  background: "#e4ebe5",
                }}
              >
                <Flex
                  align="center"
                  justify="center"
                  style={{
                    width: "100%",
                    paddingTop: "135%",
                    position: "relative",
                  }}
                >
                  {x.art ? (
                    <img
                      loading="lazy"
                      alt=""
                      src={x.art}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                      }}
                    />
                  ) : (
                    <VideoCameraOutlined
                      style={{
                        position: "absolute",
                        top: "42%",
                        fontSize: 32,
                        color: "#809284",
                      }}
                    />
                  )}
                  <Text
                    style={{
                      position: "absolute",
                      left: 0,
                      bottom: 0,
                      width: "100%",
                      textAlign: "right",
                      color: "white",
                      fontSize: mobile ? 12 : 14,
                      padding: "24px 8px 6px",
                      background: "linear-gradient(transparent,#000b)",
                    }}
                    ellipsis
                  >
                    {(x.status?.includes("限免") ? "" : x.status) ||
                      (x.live
                        ? "直播中"
                        : x.episodes?.length > 1
                          ? `${x.episodes.length} 集`
                          : x.year || x.genre)}
                  </Text>
                </Flex>
              </Button>
              <Button
                onClick={() => openItem(x)}
                type="text"
                style={{
                  width: "100%",
                  padding: 0,
                  justifyContent: "start",
                  height: 28,
                }}
              >
                <Text
                  ellipsis={{ tooltip: x.title }}
                  style={{ fontSize: mobile ? 14 : 16 }}
                >
                  {x.title}
                </Text>
              </Button>
              <Flex justify="space-between" align="center">
                <Text
                  style={{
                    fontSize: 12,
                    color: x.link ? "#6b746f" : "#288447",
                  }}
                  ellipsis
                >
                  {x.provider || "站内播放"}
                </Text>
                {fav(x)}
              </Flex>
            </Card>
          </Col>
        ))}
      </Row>
    );
  }
  function shelf(g) {
    let rows = all.filter((x) => inCategory(x, g));
    if (!rows.length) return null;
    return (
      <React.Fragment key={g}>
        <Flex
          justify="space-between"
          align="center"
          style={{ margin: "22px 0 14px" }}
        >
          <Title level={5} style={{ margin: 0, fontSize: mobile ? 17 : 21 }}>
            {g === "站内播放"
              ? "站内可播"
              : g === "连续剧"
                ? "热门连续剧"
                : g === "直播"
                  ? "直播频道"
                  : "热门" + g}
          </Title>
          <Button
            type="text"
            aria-label={"更多" + g}
            onClick={() => choose(g)}
            icon={<RightOutlined />}
            iconPlacement="end"
            style={{ color: "#67736e", paddingRight: 0 }}
          >
            {rows.length} {g === "直播" ? "个频道" : "部"}
          </Button>
        </Flex>
        {posters(rows.slice(0, mobile ? 6 : 12))}
      </React.Fragment>
    );
  }
  return (
    <>
      <Tabs
        activeKey={genre === "全部" ? "首页" : genre}
        onTabClick={choose}
        tabBarGutter={mobile ? 12 : 36}
        size={mobile ? "middle" : "large"}
        items={genres.map((key) => ({ key, label: key }))}
      />
      {home ? (
        <>
          {mobile ? (
            manual
          ) : (
            <Row gutter={24} align="middle">
              <Col span={11}>{manual}</Col>
              <Col span={13}>
                <Flex
                  justify="space-between"
                  align="center"
                  style={{ marginBottom: 12 }}
                >
                  <Title level={4} style={{ margin: 0 }}>
                    经典电影 · 站内播放
                  </Title>
                  <Button type="link" onClick={() => choose("站内播放")}>
                    全部可播 <RightOutlined />
                  </Button>
                </Flex>
                {posters(
                  all
                    .filter(
                      (x) =>
                        !x.link &&
                        ["地道战", "三毛流浪记", "冰山上的来客"].includes(
                          x.title,
                        ),
                    )
                    .slice(0, 3),
                  true,
                )}
              </Col>
            </Row>
          )}
          {headings.map(shelf)}
        </>
      ) : (
        <>
          <Flex
            gap={8}
            align="center"
            wrap
            justify="space-between"
            style={{ marginBottom: 18 }}
          >
            <Text strong>
              {term ? "搜索结果" : genre} · {matches.length} 项
            </Text>
            {genre !== "站内播放" && genre !== "直播" && (
              <Segmented
                options={["全部", "仅站内播放"]}
                value={only ? "仅站内播放" : "全部"}
                onChange={(v) => {
                  limit(v !== "全部");
                  go(1);
                }}
              />
            )}
          </Flex>
          {matches.length ? (
            posters(matches.slice((current - 1) * 30, current * 30))
          ) : (
            <Empty
              description={
                only
                  ? "此分类暂无站内片源，可切换全部或添加片单"
                  : "暂无匹配节目"
              }
            >
              <Button onClick={() => add(true)}>添加片单</Button>
            </Empty>
          )}
          <Pagination
            align="center"
            style={{ marginTop: 24 }}
            current={current}
            pageSize={30}
            total={matches.length}
            hideOnSinglePage
            showSizeChanger={false}
            simple={mobile}
            onChange={(n) => {
              go(n);
              window.scrollTo(0, 0);
            }}
          />
        </>
      )}
      <Modal
        title="用户使用手册"
        open={help}
        onCancel={() => showHelp(false)}
        footer={
          <Button
            type="primary"
            onClick={() => {
              showHelp(false);
              choose("站内播放");
            }}
          >
            浏览站内影片
          </Button>
        }
      >
        <Paragraph>
          搜索片名，或按分类浏览。选择「站内播放」可以直接用播放器观看，网络影片需要联网。
        </Paragraph>
        <Paragraph>
          带平台名的影片会在对应平台打开。付费、地区限制和登录要求由该平台决定。标有「搜索」的条目会打开搜索结果。
        </Paragraph>
        <Paragraph>
          点右上角的加号可以导入自己的节目。下载和历史记录可从搜索框旁的图标进入。
        </Paragraph>
      </Modal>
    </>
  );
}
