import React, { useState } from "react";
import { VideoPlayer, VideoSkin, Video } from "@videojs/react/video";
import "@videojs/react/video/skin.css";
import {
  Alert,
  Button,
  Flex,
  Modal,
  Select,
  Slider,
  Space,
  Tag,
  Typography,
  message,
} from "antd";
import { DesktopOutlined, ShareAltOutlined } from "@ant-design/icons";
import MediaDownload from "./Download";
import { clock } from "./library";
import PlayerNotes from "./PlayerNotes";
import usePlayback from "./usePlayback";

export default function Player({ item, record, save, close, onLine, onResolveEpisode }) {
  const {
    video,
    attach,
    index,
    line,
    ep,
    sources,
    url,
    select,
    failed,
    fallback,
    rate,
    setRate,
  } = usePlayback(item, record, save, onResolveEpisode);
  function pickEpisode(i) {
    const target = item.episodes?.[i];
    if (!target) return;
    const targetUrl = target.sources?.[0]?.url || target.url || "";
    if (!/^https?:\/\//.test(targetUrl)) {
      onResolveEpisode?.(i);
      return;
    }
    select(i);
  }
  const [sharing, share] = useState(false);
  const [notice, context] = message.useMessage();
  const title = `${item.title} · ${ep.name}`;
  const link = new URL(url, location.href);
  const shareable =
    !item.local &&
    !url.startsWith("/") &&
    ["http:", "https:"].includes(link.protocol);
  async function action(fn) {
    try {
      await fn();
    } catch (e) {
      if (e.name !== "AbortError")
        notice.warning("当前设备未提供此功能，或操作已取消。");
    }
  }
  return (
    <Modal
      open
      width={1024}
      centered
      title={title}
      footer={null}
      onCancel={close}
    >
      {context}

      <Flex vertical gap={12}>
        <VideoPlayer>
          <VideoSkin
            style={{ width: "100%", aspectRatio: "16/9", maxHeight: "60vh" }}
          >
            <Video ref={attach} playsInline />
          </VideoSkin>
        </VideoPlayer>
        {failed ? (
          <Alert
            type="warning"
            showIcon
            title="所有线路播放失败，请检查地址、编码或跨域设置。"
            action={
              <Button
                onClick={() => {
                  const currentUrl = sources?.[line]?.url || "";
                  if (!/^https?:\/\//.test(currentUrl)) onResolveEpisode?.(index);
                  else select(index, line);
                }}
              >
                重新加载
              </Button>
            }
          />
        ) : (
          fallback && (
            <Alert
              type="info"
              showIcon
              title={`播放异常，已自动切换至${sources[line].name}`}
            />
          )
        )}
        <Flex wrap gap={10} align="center">
          {item.live && <Tag color="red">直播</Tag>}
          <Select
            aria-label="播放线路"
            style={{ width: 150 }}
            value={line}
            options={sources.map((s, value) => ({ value, label: s.name }))}
            onChange={(v) => select(index, v)}
          />
          {!item.live && (
            <Select
              aria-label="倍速"
              style={{ width: 110 }}
              value={rate}
              options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => ({
                value,
                label: value + " 倍速",
              }))}
              onChange={setRate}
            />
          )}
          {"remote" in HTMLMediaElement.prototype && (
            <Button
              icon={<DesktopOutlined />}
              onClick={() => action(() => video.remote.prompt())}
            >
              投屏
            </Button>
          )}
          {!item.live && (
            <MediaDownload
              key={url}
              url={url}
              title={item.title + "-" + ep.name}
              episode={ep}
              item={item}
            />
          )}
          {navigator.userAgent.includes("XNMMobile") && (
            <Button href="xnm://pip">画中画</Button>
          )}
          <Button icon={<ShareAltOutlined />} onClick={() => share(true)}>
            分享
          </Button>
          <Space>
            亮度
            <Slider
              style={{ width: 90 }}
              min={30}
              max={150}
              defaultValue={100}
              onChange={(v) => {
                video.style.filter = `brightness(${v}%)`;
              }}
            />
          </Space>
          {!item.live && record?.index === index && record.time > 0 && (
            <Typography.Text type="secondary">
              进度 {clock(record.time)}
            </Typography.Text>
          )}
        </Flex>
        {item.lineNames?.length > 1 && (
          <Flex wrap gap={8} align="center">
            <Typography.Text type="secondary">原版线路</Typography.Text>
            {item.lineNames.map((n) => (
              <Button
                key={n}
                size="small"
                type={item.lineName === n ? "primary" : "default"}
                onClick={() => onLine?.(n, index)}
              >
                {n}
              </Button>
            ))}
            {!item.playable && (
              <Typography.Text type="warning">
                该线路为加密源，播放时自动解析
              </Typography.Text>
            )}
          </Flex>
        )}
        {item.episodes.length > 1 && (
          <Flex wrap gap={8}>
            {!item.live && (
              <Space.Compact>
                <Button
                  disabled={index === 0}
                  onClick={() => pickEpisode(index - 1)}
                >
                  上一集
                </Button>
                <Button
                  disabled={index === item.episodes.length - 1}
                  onClick={() => pickEpisode(index + 1)}
                >
                  下一集
                </Button>
              </Space.Compact>
            )}
            {item.episodes.map((e, i) => (
              <Button
                key={i}
                type={index === i ? "primary" : "default"}
                onClick={() => {
                  if (index !== i) pickEpisode(i);
                }}
              >
                {e.name}
              </Button>
            ))}
          </Flex>
        )}
        <PlayerNotes
          key={JSON.stringify([item.id, index])}
          item={item}
          index={index}
          ep={ep}
          video={video}
        />
      </Flex>
      <Modal
        open={sharing}
        title="分享"
        onCancel={() => share(false)}
        footer={null}
      >
        <Typography.Paragraph copyable>{title}</Typography.Paragraph>
        {shareable ? (
          <Typography.Paragraph copyable style={{ overflowWrap: "anywhere" }}>
            {link.href}
          </Typography.Paragraph>
        ) : (
          <Typography.Paragraph type="secondary">
            本地文件仅分享标题。
          </Typography.Paragraph>
        )}
        {sharing && navigator.userAgent.includes("XNMMobile") && (
          <Button
            href={
              "xnm://share?text=" +
              encodeURIComponent(title + (shareable ? " " + link.href : ""))
            }
          >
            系统分享
          </Button>
        )}
        {navigator.share && (
          <Button
            type="primary"
            onClick={() =>
              action(() =>
                navigator.share({
                  title,
                  text: title,
                  ...(shareable && { url: link.href }),
                }),
              )
            }
          >
            系统分享
          </Button>
        )}
      </Modal>
    </Modal>
  );
}
