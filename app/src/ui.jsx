import React from "react";
import {
  VideoCameraOutlined,
  RightOutlined,
  LeftOutlined,
  HomeOutlined,
  BarChartOutlined,
  SmileOutlined,
} from "@ant-design/icons";

/* 图片统一走同源代理，原版封面是 http 资源，https 页面直连会被拦截 */
export function pic(url) {
  const u = String(url || "").trim();
  if (!u) return "";
  if (u.startsWith("/") || u.startsWith("data:") || u.startsWith("blob:"))
    return u;
  if (/^https?:\/\//i.test(u)) return "/api/img?url=" + encodeURIComponent(u);
  return "";
}

export function Poster({ item, onClick, rank, sub }) {
  const art = pic(item.art || item.pic);
  return (
    <button className="poster" onClick={onClick} aria-label={item.title} title={item.title}>
      <div className={"poster-img" + (art ? "" : " no-art")}>
        {art ? (
          <img
            loading="lazy"
            alt=""
            src={art}
            onError={(e) => e.currentTarget.parentElement.classList.add("img-failed")}
          />
        ) : null}
        <span className="ph" aria-hidden="true">
          <VideoCameraOutlined />
        </span>
        {rank ? <span className="rank-no">{rank}</span> : null}
        {item.remarks || item.status ? (
          <span className="poster-badge">{item.remarks || item.status}</span>
        ) : null}
      </div>
      <div className="poster-title" title={item.title}>
        {item.title}
      </div>
      {sub ? <div className="poster-sub">{sub}</div> : null}
    </button>
  );
}

export function ListCard({ item, onClick, meta, desc, tags, badge }) {
  const art = pic(item.art || item.pic);
  return (
    <button className="listcard" onClick={onClick} title={item.title}>
      <div className={"listcard-pic" + (art ? "" : " no-art")}>
        {art ? (
          <img
            loading="lazy"
            alt=""
            src={art}
            onError={(e) => e.currentTarget.parentElement.classList.add("img-failed")}
          />
        ) : null}
        <span className="ph" aria-hidden="true">
          <VideoCameraOutlined />
        </span>
        {badge ? <span className="poster-badge">{badge}</span> : null}
      </div>
      <div className="listcard-body">
        <div className="listcard-title" title={item.title}>
          {item.title}
        </div>
        {meta ? <div className="listcard-meta">{meta}</div> : null}
        {desc ? <div className="listcard-desc">{desc}</div> : null}
        {tags?.length ? (
          <div className="listcard-tags">
            {tags.slice(0, 4).map((t) => (
              <span className="chip" key={t}>
                {t}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </button>
  );
}

export function SkeletonList({ rows = 6 }) {
  return (
    <div className="search-loading" aria-busy="true" aria-label="搜索中">
      {Array.from({ length: rows }).map((_, i) => (
        <div className="skel-card" key={i}>
          <div className="skel-pic" />
          <div className="skel-lines">
            <div className="skel-line w60" />
            <div className="skel-line w90" />
            <div className="skel-line" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SectionHeader({ title, extra, onMore }) {
  return (
    <div className="xnm-section">
      <h2>{title}</h2>
      {extra ? (
        <button className="xnm-more" onClick={onMore} type="button">
          {extra}
          <RightOutlined style={{ fontSize: 10 }} />
        </button>
      ) : null}
    </div>
  );
}

export function BackBar({ title, onBack, right }) {
  return (
    <div className="search-top">
      <button
        className="xnm-iconbtn"
        onClick={onBack}
        aria-label="返回"
        type="button"
      >
        <LeftOutlined />
      </button>
      <div style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>{title}</div>
      {right}
    </div>
  );
}

const TabIcons = {
  home: <HomeOutlined />,
  rank: <BarChartOutlined />,
  me: <SmileOutlined />,
};

export function TabBar({ active, onChange, showHome = true }) {
  return (
    <nav className="xnm-tabbar">
      {[
        ...(showHome ? [["home", "首页"]] : []),
        ["rank", "排行榜"],
        ["me", "我的"],
      ].map(([key, label]) => (
        <button
          key={key}
          type="button"
          className={"xnm-tab" + (active === key ? " on" : "")}
          onClick={() => onChange(key)}
        >
          {TabIcons[key]}
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

export const ICP = "蜀ICP备2023033701号";

export function IcpFooter() {
  return (
    <div className="xnm-icp">
      <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">
        {ICP}
      </a>
    </div>
  );
}
