import React from "react";
import {
  VideoCameraOutlined,
  RightOutlined,
  LeftOutlined,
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
    <button className="poster" onClick={onClick} aria-label={item.title}>
      <div className="poster-img">
        {art ? (
          <img loading="lazy" alt="" src={art} onError={(e) => (e.currentTarget.style.opacity = 0)} />
        ) : (
          <span className="ph">
            <VideoCameraOutlined />
          </span>
        )}
        {rank ? <span className="rank-no">{rank}</span> : null}
        {item.remarks || item.status ? (
          <span className="poster-badge">{item.remarks || item.status}</span>
        ) : null}
      </div>
      <div className="poster-title">{item.title}</div>
      {sub ? <div className="poster-sub">{sub}</div> : null}
    </button>
  );
}

export function ListCard({ item, onClick, meta, desc, tags, badge }) {
  const art = pic(item.art || item.pic);
  return (
    <button className="listcard" onClick={onClick}>
      <div className="listcard-pic">
        {art ? <img loading="lazy" alt="" src={art} onError={(e) => (e.currentTarget.style.opacity = 0)} /> : null}
        {badge ? <span className="poster-badge">{badge}</span> : null}
      </div>
      <div className="listcard-body">
        <div className="listcard-title">{item.title}</div>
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
      <h3>{title}</h3>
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
  home: (
    <svg viewBox="0 0 24 24" width="23" height="23" fill="none">
      <path
        d="M3.6 10.6 12 3.8l8.4 6.8V20a1 1 0 0 1-1 1h-5v-6h-4.8v6h-5a1 1 0 0 1-1-1z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  ),
  rank: (
    <svg viewBox="0 0 24 24" width="23" height="23" fill="none">
      <rect x="4" y="12" width="3.4" height="8" rx="1" stroke="currentColor" strokeWidth="1.7" />
      <rect x="10.3" y="7" width="3.4" height="13" rx="1" stroke="currentColor" strokeWidth="1.7" />
      <rect x="16.6" y="10" width="3.4" height="10" rx="1" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  ),
  me: (
    <svg viewBox="0 0 24 24" width="23" height="23" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="9" cy="10.2" r="1.05" fill="currentColor" />
      <circle cx="15" cy="10.2" r="1.05" fill="currentColor" />
      <path d="M8.6 14.4c.9 1.1 2 1.7 3.4 1.7s2.5-.6 3.4-1.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  ),
};

export function TabBar({ active, onChange }) {
  return (
    <nav className="xnm-tabbar">
      {[
        ["home", "首页"],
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
