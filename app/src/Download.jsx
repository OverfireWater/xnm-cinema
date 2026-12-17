import React, { useEffect, useState, useRef } from "react";
import {
  DownloadOutlined,
  CloseOutlined,
  PauseOutlined,
} from "@ant-design/icons";
import { Button } from "antd";
// In-memory chunks are limited on mobile. Larger downloads use the browser's own manager.
const limit = 256 * 1024 * 1024;
import { saveOffline, useOffline } from "./offline";
export default function MediaDownload({ url, title, item }) {
  const rows = useOffline();
  const job = rows.find((r) => r.url === url);
  if (
    !url ||
    item?.live ||
    /\.m3u8($|[?#])/i.test(url) ||
    url.startsWith("blob:")
  )
    return null;
  return (
    <>
      {navigator.userAgent.includes("XNMMobile") ? (
        <Button href={url} download icon={<DownloadOutlined />}>
          下载
        </Button>
      ) : (
        <DirectDownload url={url} title={title} />
      )}
      <Button
        disabled={["已完成", "运行中"].includes(job?.state)}
        onClick={() => saveOffline(url, title)}
      >
        {job?.state === "已完成"
          ? "已缓存"
          : job?.state === "运行中"
            ? "正在缓存"
            : job
              ? "重新缓存"
              : "离线缓存"}
      </Button>
    </>
  );
}
function DirectDownload({ url, title }) {
  const [status, set] = useState("下载"),
    [active, toggle] = useState(false),
    [blocked, external] = useState(false);
  const state = useRef({ chunks: [], offset: 0, tag: "" }).current;
  useEffect(
    () => () => {
      state.controller?.abort();
      state.chunks = [];
    },
    [],
  );
  function stop(clear) {
    state.controller?.abort();
    toggle(false);
    if (clear) {
      state.chunks = [];
      state.offset = 0;
      set("下载");
    } else set("继续下载");
  }
  async function download() {
    const controller = (state.controller = new AbortController());
    toggle(true);
    set("连接中");
    try {
      const headers = {};
      if (state.offset) headers.Range = `bytes=${state.offset}-`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!res.ok) throw Error("加载失败");
      if (res.status === 200) {
        state.offset = 0;
        state.chunks = [];
      }
      const tag = res.headers.get("etag") || res.headers.get("last-modified");
      const range = res.headers.get("content-range");
      if (
        res.status === 206 &&
        (!range?.startsWith(`bytes ${state.offset}-`) || state.tag !== tag)
      )
        throw Error("文件已更改");
      state.tag = tag;
      const len = Number(res.headers.get("content-length"));
      const total = len ? state.offset + len : 0;
      if (total > limit) throw Error("文件过大");
      const reader = res.body.getReader();
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        if (controller.signal.aborted) return;
        state.chunks.push(value);
        state.offset += value.length;
        if (state.offset > limit) throw Error("文件过大");
        set(
          total
            ? `${Math.floor((state.offset / total) * 100)}%`
            : `${(state.offset / 1048576).toFixed(1)} MB`,
        );
      }
      if (controller.signal.aborted) return;
      if (total && state.offset !== total) throw Error("下载中断");
      const link = document.createElement("a");
      link.download =
        title +
        (new URL(url, location.href).pathname.match(
          /\.(mp4|webm|mov|mkv)$/i,
        )?.[0] || ".mp4");
      link.href = URL.createObjectURL(
        new Blob(state.chunks, {
          type: res.headers.get("content-type") || "video/mp4",
        }),
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      stop(true);
    } catch {
      if (!controller.signal.aborted) {
        stop(true);
        external(true);
      }
    }
  }
  if (/\.m3u8($|[?#])/i.test(url) || url.startsWith("blob:")) return null;
  if (url.startsWith("/"))
    return (
      <Button href={url} download icon={<DownloadOutlined />}>
        下载
      </Button>
    );
  if (blocked)
    return (
      <>
        <Button onClick={() => external(false)}>重试下载</Button>
        <Button href={url} target="_blank" rel="noreferrer">
          浏览器打开
        </Button>
      </>
    );
  return (
    <>
      <Button
        icon={active ? <PauseOutlined /> : <DownloadOutlined />}
        onClick={() => (active ? stop(false) : download())}
      >
        {status}
      </Button>
      {(active || state.offset > 0) && (
        <Button
          aria-label="取消下载"
          onClick={() => stop(true)}
          icon={<CloseOutlined />}
        />
      )}
    </>
  );
}
