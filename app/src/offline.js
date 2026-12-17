import { createStore, set, delMany, entries, getMany } from "idb-keyval";
import { useSyncExternalStore } from "react";
const store = createStore("xnm-video", "cache");
const subscribers = new Set(),
  controllers = new Map();
let snapshot = [];
const subscribe = (fn) => {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
};
const notify = () => subscribers.forEach((fn) => fn());
export const useOffline = () => useSyncExternalStore(subscribe, () => snapshot);
const key = (row) => "job:" + row.id;
const chunks = (row) =>
  Array.from({ length: row.count }, (_, i) => `${row.id}:${i}`);
// Store metadata separately to avoid loading video data on startup.
const jobs = createStore("xnm-index", "jobs");
const ready = entries(jobs)
  .then((rows) => {
    snapshot = rows.map(([, row]) => ({
      ...row,
      state: row.state === "运行中" ? "已暂停" : row.state,
    }));
    notify();
  })
  .catch(() => {});
function publish(row) {
  snapshot = [row, ...snapshot.filter((x) => x.id !== row.id)];
  notify();
}
async function commit(row) {
  await set(key(row), row, jobs);
  publish(row);
}
export async function saveOffline(url, title) {
  await ready;
  const old = snapshot.find((x) => x.url === url);
  if (old?.state === "已完成" || controllers.has(url)) return;
  const controller = new AbortController();
  controllers.set(url, controller);
  const { signal } = controller;
  let row = {
    id: Date.now() + "-" + Math.random(),
    title,
    url,
    count: 0,
    bytes: 0,
    total: 0,
    ...old,
    state: "运行中",
    problem: "",
  };
  try {
    await commit(row);
    const headers = {};
    if (row.bytes && row.tag) {
      headers.Range = `bytes=${row.bytes}-`;
      headers["If-Range"] = row.tag;
    }
    const res = await fetch(url, {
      headers,
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!res.ok || !res.body) throw Error("服务器返回 " + res.status);
    const range = res.headers.get("content-range"),
      type = res.headers.get("content-type") || "video/mp4";
    if (/text\/|json|mpegurl/i.test(type))
      throw Error("此地址不是单个视频文件");
    if (res.status === 206 && !range?.startsWith(`bytes ${row.bytes}-`))
      throw Error("分段响应不匹配，请删除后重试");
    if (res.status === 200 && row.bytes) {
      await delMany(chunks(row), store);
      row = { ...row, bytes: 0, count: 0 };
      await commit(row);
    }
    const tag = res.headers.get("etag") || res.headers.get("last-modified");
    const size = Number(res.headers.get("content-length"));
    row = { ...row, tag, type, total: size ? size + row.bytes : 0 };
    const reader = res.body.getReader();
    let buffer = [],
      length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (signal.aborted) throw Error("已暂停");
      if (value) {
        buffer.push(value);
        length += value.length;
      }
      if (length && (length >= 1024 * 1024 || done)) {
        await set(`${row.id}:${row.count}`, new Blob(buffer), store);
        row = { ...row, bytes: row.bytes + length, count: row.count + 1 };
        buffer = [];
        length = 0;
        await commit(row);
      }
      if (done) break;
    }
    if (!row.bytes || (row.total && row.total !== row.bytes))
      throw Error("文件传输不完整");
    await commit({ ...row, state: "已完成", total: row.bytes });
  } catch (e) {
    const failed = {
      ...row,
      state: signal.aborted ? "已暂停" : "失败",
      problem: signal.aborted
        ? ""
        : e.name === "QuotaExceededError"
          ? "设备空间不足"
          : "下载失败，请检查网络、跨域和存储权限。" + e.message,
    };
    await commit(failed).catch(() => publish(failed));
  } finally {
    controllers.delete(url);
  }
}
export function pause(row) {
  controllers.get(row.url)?.abort();
}
export async function removeOffline(row) {
  if (controllers.has(row.url)) return;
  await delMany(chunks(row), store);
  await delMany([key(row)], jobs);
  snapshot = snapshot.filter((x) => x.id !== row.id);
  notify();
}
export async function openOffline(row) {
  const blobs = await getMany(chunks(row), store);
  if (blobs.some((b) => !b)) throw Error("离线数据缺失，请重新缓存");
  return URL.createObjectURL(new Blob(blobs, { type: row.type }));
}
