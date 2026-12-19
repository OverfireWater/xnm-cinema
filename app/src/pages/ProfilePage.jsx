import React from "react";
import {
  StarOutlined,
  DownloadOutlined,
  SettingOutlined,
  HistoryOutlined,
  RightOutlined,
} from "@ant-design/icons";

export default function ProfilePage({
  name,
  historyCount,
  latest,
  starCount,
  downloadCount,
  onNav,
  onSettings,
}) {
  const actions = [
    {
      key: "favorites",
      title: "我的收藏",
      icon: <StarOutlined />,
      hint: starCount ? `已收藏 ${starCount} 部` : "查看收藏的影片",
    },
    {
      key: "downloads",
      title: "我的下载",
      icon: <DownloadOutlined />,
      hint: downloadCount ? `已下载 ${downloadCount} 部` : "管理离线缓存",
    },
    {
      key: "settings",
      title: "设置",
      icon: <SettingOutlined />,
      hint: "播放偏好与历史管理",
    },
  ];
  return (
    <div className="page-pad profile-page">
      <div className="profile-head">
        <div className="profile-avatar">
          <img src="/avatar.svg" alt="用户头像" />
        </div>
        <div className="profile-identity">
          <h1 className="profile-name">{name || "青橘汽水"}</h1>
          <div className="profile-sub">
            <span>已登录</span>
            <span>无广告版</span>
          </div>
        </div>
      </div>

      <div className="profile-body">
        <button
          type="button"
          className="profile-card profile-row"
          onClick={() => onNav("history")}
        >
          <span className="profile-icon">
            <HistoryOutlined />
          </span>
          <span className="profile-label">
            <strong>观看历史</strong>
            <span>
              {latest
                ? `上次观看 · ${[latest.title, latest.episodeName].filter(Boolean).join(" · ")}`
                : "暂无观看记录"}
            </span>
          </span>
          <span className="profile-more">
            {historyCount ? `${historyCount} 部` : "查看全部"}
            <RightOutlined />
          </span>
        </button>

        <h2>常用功能</h2>
        <div className="func-grid">
          {actions.map(({ key, title, icon, hint }) => (
            <button
              key={key}
              type="button"
              className={`profile-card func ${key}`}
              onClick={key === "settings" ? onSettings : () => onNav(key)}
            >
              <span className="profile-icon">{icon}</span>
              <span className="profile-label">
                <strong>{title}</strong>
                <span>{hint}</span>
              </span>
              <RightOutlined className="profile-arrow" />
            </button>
          ))}
        </div>
      </div>
      <div className="profile-signature">青橘放映室</div>
    </div>
  );
}
