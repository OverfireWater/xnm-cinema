import { useState } from "react";
import documentaries from "./documentaries.json" with { type: "json" };
export const channels = [
  [
    "DW English",
    "https://dwamdstream104.akamaized.net/hls/live/2015530/dwstream104/index.m3u8",
  ],
  ["Al Jazeera Arabic", "https://live-hls-web-aja.getaj.net/AJA/index.m3u8"],
].map(([title, url]) => ({
  id: "live:" + title,
  title,
  genre: "直播",
  live: true,
  episodes: [{ name: "直播", url }],
}));
export const films = documentaries;
export const catalog = [
  {
    id: "sintel",
    banner: "/media/hero.jpg",
    title: "辛特尔",
    en: "SINTEL",
    genre: "奇幻",
    year: "2010",
    art: "/media/sintel.jpg",
    desc: "为找回失散的小龙，少女辛特尔独自踏上穿越荒漠与雪山的旅途。",
    episodes: [{ name: "预告片", url: "/media/sintel.mp4" }],
  },
  {
    id: "bunny",
    title: "大雄兔",
    en: "BIG BUCK BUNNY",
    genre: "喜剧",
    year: "2008",
    art: "/media/bunny.jpg",
    desc: "三个爱捣蛋的小家伙打破了森林的宁静。温和的大兔子决定给它们上一课。",
    episodes: [
      { name: "预告片", url: "/media/bunny.mp4" },
      {
        name: "正片 · 在线",
        url: "https://media.w3.org/2010/05/bunny/movie.mp4",
      },
    ],
  },
  {
    id: "steel",
    title: "钢铁之泪",
    en: "TEARS OF STEEL",
    genre: "科幻",
    year: "2012",
    art: "/media/steel.jpg",
    desc: "在未来的阿姆斯特丹，一群科学家试图重演一段记忆，阻止机器人毁灭世界。",
    episodes: [
      {
        name: "正片 · HLS",
        url: "https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8",
      },
    ],
  },
];
export function persistent(name, initial) {
  const key = "xnm.v1." + name;
  const [state, set] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? initial;
    } catch {
      return initial;
    }
  });
  return [
    state,
    (v) => {
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        alert("本地存储空间不足，当前更改仅本次有效");
      }
      set(v);
    },
  ];
}
export function source(text) {
  const url = new URL(text.trim());
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("请填写 HTTP 或 HTTPS 媒体直链");
  return url.href;
}
export function parseList(text) {
  let list = [];
  if (text.trim().startsWith("[")) list = JSON.parse(text);
  else {
    let title = "",
      genre = "",
      live = false;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith("#EXTINF:")) {
        title = line.slice(line.indexOf(",") + 1);
        genre = line.match(/group-title="([^"]+)"/i)?.[1] || "";
        live = /^#EXTINF:-1/.test(line);
      } else if (line && !line.startsWith("#")) {
        list.push({ title: title || line, url: line, genre, live });
        genre = "";
        live = false;
        title = "";
      }
    }
  }
  if (!list.length || list.length > 1000 || text.includes("#EXT-X-"))
    throw Error("请导入 1–1000 条节目。HLS 请直接添加播放地址。");
  return list.map((x) => {
    if (
      x.episodes &&
      (!Array.isArray(x.episodes) ||
        !x.episodes.length ||
        x.episodes.length > 1000)
    )
      throw Error("分集列表应包含 1–1000 集");
    const episodes = (x.episodes || [x]).map((e, i) => {
      const lines = e.sources?.length ? e.sources : [e];
      if (!Array.isArray(lines) || lines.length > 20)
        throw Error("每集最多 20 条播放线路");
      const sources = lines.map((v, k) => ({
        name: String(v.name || `线路 ${k + 1}`),
        url: source(typeof v === "string" ? v : v.url),
      }));
      return {
        name: String(e.name || (x.live ? "直播" : `第 ${i + 1} 集`)),
        url: sources[0].url,
        sources,
      };
    });
    return {
      id: episodes[0].url,
      title: String(x.title || episodes[0].url),
      genre: String(x.genre || (x.live ? "直播" : "导入")),
      live: !!x.live,
      desc: String(x.desc || ""),
      year: String(x.year || ""),
      art: x.art ? source(x.art) : undefined,
      episodes,
    };
  });
}
export function clock(t = 0) {
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t % 60)]
    .map((x) => String(x).padStart(2, "0"))
    .join(":")
    .replace(/^00:/, "");
}
