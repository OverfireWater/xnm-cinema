import React, { useEffect, useRef, useState } from "react";
import { VideoPlayer, VideoSkin, Video } from "@videojs/react/video";
import "@videojs/react/video/skin.css";
import {
  Alert,
  Button,
  Flex,
  Modal,
  Slider,
  Typography,
  Space,
  Select,
} from "antd";
import { DesktopOutlined } from "@ant-design/icons";
import MediaDownload from "./Download";
import { clock } from "./library";
export default function Player({ item, record, save, close }) {
  const [index, select] = useState(
      item.episodes[record?.index] ? record.index : 0,
    ),
    [err, error] = useState(""),
    [rate, speed] = useState(1),
    [retry, again] = useState(0);
  const [video, attach] = useState(null),
    ep = item.episodes[index],
    progress = useRef(save);
  progress.current = save;
  useEffect(() => {
    let gone = false,
      hls,
      last = 0;
    if (!video) return;
    error("");
    const fail = () => error("播放失败，请检查地址、编码或跨域设置。");
    const sync = () => {
      if (video.currentTime > 0)
        progress.current({
          index,
          time: video.ended ? 0 : video.currentTime,
          duration: Number.isFinite(video.duration) ? video.duration : 0,
        });
    };
    video.ontimeupdate = () => {
      if (Date.now() - last > 3000) {
        sync();
        last = Date.now();
      }
    };
    let lock;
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
        } catch {}
      }
    };
    document.addEventListener("visibilitychange", keepAwake);
    video.onplay = keepAwake;
    video.onpause = () => {
      sync();
      release();
    };
    video.onerror = fail;
    video.onended = () => {
      sync();
      if (index + 1 < item.episodes.length) select(index + 1);
    };
    video.onloadedmetadata = () => {
      video.playbackRate = rate;
      if (record?.index === index && record.time < video.duration - 2)
        video.currentTime = record.time;
      video.play().catch(() => {});
    };
    if (
      /\.m3u8($|[?#])/i.test(ep.url) &&
      !video.canPlayType("application/vnd.apple.mpegurl")
    ) {
      import("hls.js")
        .then(({ default: Hls }) => {
          if (gone) return;
          if (!Hls.isSupported()) return fail();
          hls = new Hls();
          hls.on(Hls.Events.ERROR, (_, e) => {
            if (e.fatal) fail();
          });
          hls.loadSource(ep.url);
          hls.attachMedia(video);
        })
        .catch(fail);
    } else video.src = ep.url;
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", keepAwake);
      video.onplay = null;
      release();
      sync();
      video.onloadedmetadata =
        video.ontimeupdate =
        video.onpause =
        video.onended =
        video.onerror =
          null;
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
  }, [video, ep, retry]);
  async function action(fn) {
    try {
      await fn();
    } catch {
      error("当前设备未提供此功能，或操作已取消。");
    }
  }
  return (
    <Modal
      open
      width={1024}
      centered
      title={`${item.title} · ${ep.name}`}
      footer={null}
      onCancel={close}
    >
      <Flex vertical gap={16}>
        <VideoPlayer>
          <VideoSkin
            style={{ width: "100%", aspectRatio: "16/9", maxHeight: "60vh" }}
          >
            <Video ref={attach} playsInline />
          </VideoSkin>
        </VideoPlayer>
        {err && (
          <Alert
            type="warning"
            title={err}
            action={<Button onClick={() => again(retry + 1)}>重新加载</Button>}
          />
        )}
        <Flex gap={12} align="center" wrap>
          <Select
            aria-label="倍速"
            style={{ width: 110 }}
            value={rate}
            options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => ({
              value,
              label: value + " 倍速",
            }))}
            onChange={(v) => {
              video.playbackRate = v;
              speed(v);
            }}
          />
          {"remote" in HTMLMediaElement.prototype && (
            <Button
              icon={<DesktopOutlined />}
              onClick={() => action(() => video.remote.prompt())}
            >
              投屏
            </Button>
          )}
          <MediaDownload
            key={ep.url}
            url={ep.url}
            title={item.title + "-" + ep.name}
          />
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
          {record?.time > 0 && (
            <Typography.Text type="secondary">
              进度 {clock(record.time)}
            </Typography.Text>
          )}
        </Flex>
        <Flex wrap gap={10}>
          {item.episodes.map((e, i) => (
            <Button
              key={i}
              type={index === i ? "primary" : "default"}
              onClick={() => select(i)}
            >
              {e.name}
            </Button>
          ))}
        </Flex>
      </Flex>
    </Modal>
  );
}
