import React from "react";
import {
  StarOutlined,
  DownloadOutlined,
  ShareAltOutlined,
  BellOutlined,
  MessageOutlined,
  SettingOutlined,
  RightOutlined,
  UserOutlined,
} from "@ant-design/icons";

export default function ProfilePage({
  name,
  historyCount,
  starCount,
  downloadCount,
  onNav,
  onShare,
  onMessages,
  onRequest,
  onSettings,
}) {
  return (
    <div className="page-pad" style={{ margin: "-10px -14px 0" }}>
      <div className="profile-head">
        <div className="profile-avatar">
          <UserOutlined style={{ fontSize: 46, color: "#fff" }} />
        </div>
        <div className="profile-name">{name || "未登录"}</div>
      </div>

      <div className="profile-body">
        <div className="profile-card">
          <button type="button" className="profile-row" onClick={() => onNav("history")}>
            <span>观看历史</span>
            <span className="right">
              {historyCount ? `${historyCount} 部` : ""}
              <RightOutlined style={{ fontSize: 12 }} />
            </span>
          </button>
        </div>

        <div className="profile-card" style={{ marginTop: 14 }}>
          <div className="profile-funcs">
            <h4>常用功能</h4>
            <div className="func-grid">
              <button type="button" className="func" onClick={() => onNav("favorites")}>
                <StarOutlined />
                我的收藏
                {starCount ? (
                  <span style={{ fontSize: 10, color: "#b3b8bd", marginTop: -4 }}>{starCount}</span>
                ) : null}
              </button>
              <button type="button" className="func" onClick={() => onNav("downloads")}>
                <DownloadOutlined />
                我的下载
                {downloadCount ? (
                  <span style={{ fontSize: 10, color: "#b3b8bd", marginTop: -4 }}>{downloadCount}</span>
                ) : null}
              </button>
              <button type="button" className="func" onClick={onShare}>
                <ShareAltOutlined />
                分享APP
              </button>
              <button type="button" className="func" onClick={onMessages}>
                <BellOutlined />
                系统消息
              </button>
              <button type="button" className="func" onClick={onRequest}>
                <MessageOutlined />
                留言求片
              </button>
              <button type="button" className="func" onClick={onSettings}>
                <SettingOutlined />
                设置
              </button>
            </div>
          </div>
        </div>

        <div style={{ textAlign: "center", color: "#b3b8bd", fontSize: 11, padding: "26px 0 10px" }}>
          小柠檬 · 原版线路复刻
        </div>
      </div>
    </div>
  );
}
