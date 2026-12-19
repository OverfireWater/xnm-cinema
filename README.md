<div align="center">
  <img src="app/public/logo.png" width="88" alt="青橘放映室" />

  <h1>青橘放映室 · xnm-cinema</h1>

  <p>青橘放映室的影视聚合 Web 客户端：无广告、免登录，PC 与移动端自适应。<br/>搜索、分类、详情、线路切换、播放与评论浏览全部在浏览器内完成。</p>

  <p>
    <a href="https://github.com/OverfireWater/xnm-cinema"><img alt="Stars" src="https://img.shields.io/github/stars/OverfireWater/xnm-cinema?style=flat-square&logo=github&label=Stars&color=1faa4b" /></a>
    <a href="https://github.com/OverfireWater/xnm-cinema"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-1faa4b?style=flat-square" /></a>
    <a href="https://github.com/OverfireWater/xnm-cinema"><img alt="Star Trend" src="https://img.shields.io/badge/Star%20Trend-上涨趋势-1faa4b?style=flat-square&logo=github" /></a>
    <a href="https://github.com/OverfireWater/xnm-cinema"><img alt="Downloads" src="https://img.shields.io/github/downloads/OverfireWater/xnm-cinema/total?style=flat-square&label=Downloads&color=1faa4b" /></a>
    <a href="https://github.com/OverfireWater/xnm-cinema"><img alt="Views" src="https://hits.seeyoufarm.com/api/count/incr/badge.svg?url=https%3A%2F%2Fgithub.com%2FOverfireWater%2Fxnm-cinema&count_bg=%231FAA4B&title_bg=%23555555&icon=github.svg&icon_color=%23E7E7E7&title=Views&edge_flat=true" /></a>
    <a href="https://github.com/OverfireWater/xnm-cinema"><img alt="Version" src="https://img.shields.io/badge/version-2.4.0%20adfree-1faa4b?style=flat-square" /></a>
  </p>
</div>

## 项目简介

青橘放映室是一个基于 React 的影视聚合前端，面向 PC 浏览器、Android WebView 和 Linux GTK 桌面客户端提供统一的页面与播放体验。项目不包含广告 SDK、统计 SDK 与账号体系，所有页面、加解密与线路解析都在浏览器内完成，服务端只做静态托管与透明转发。

- 线上演示：<https://xnm.gzykzy.top/>
- 当前版本：`2.4.0` / 无广告版，对应 tag [`v2.4.0-adfree`](https://github.com/OverfireWater/xnm-cinema)
- 开源协议：MIT

## 界面预览

| PC 首页 | PC 详情页 |
| --- | --- |
| ![PC 首页](docs/pc-home.png) | ![PC 详情页](docs/pc-detail.png) |

## 功能特性

### PC 端

- 左侧固定 tab 导航：首页 / 排行榜 / 我的 + 全部分类，顶部横滑分类改为纵向排列。
- 首页顶部固定搜索 header；其他页面搜索栏保留在左上角。
- 影视卡片恢复原版上下结构，大封面在上、标题在下，从左到右自适应排列。
- 整块主内容区使用 5px 留白与圆角卡片包裹；详情页分上下两个板块。
- 上板块左侧为播放窗口，右侧为影片信息、操作按钮与线路切换。
- 下板块为「选集 / 评论」两个 tab：选集每页最多 5 行、支持上一页 / 下一页；评论只读展示，不保留评论输入框。
- 播放器支持播放 / 暂停、上下集、进度拖动、倍速、放大（网页内全屏）、画中画与全屏。
- 左下角提供「版本更新」入口，可直接查看当前版本。
- 「我的」页展示已登录状态：卡通头像与昵称；PC 端改为左右分栏账户面板。

### 通用

- 原版片库搜索：实时搜索、搜索历史、热门搜索与分页加载。
- 分类货架：电影、电视剧、综艺、动漫、儿童、短剧，支持最新 / 最热 / 好评排序。
- 详情页：多线路切换、加密线路按需解析、收藏、分享、作品信息与剧情简介。
- 评论浏览：置顶、分页、楼中楼、点赞与举报；移动端保留发布评论。
- 观看历史：集数、进度、线路记录，支持断点续播与清空。
- 本地片库：导入 JSON / M3U、本地视频、点播直链与订阅。
- 响应式：PC（≥1024px）使用左侧导航；平板与手机保持原版顶部 / 底部导航。
- 页脚备案号随内容滚动，固定在主内容区底部，不悬浮遮挡。

## 技术栈

- React 19 + Vite 7
- Ant Design 6 + @ant-design/icons
- hls.js（按需加载）
- 浏览器 WebCrypto / AES-CBC 加解密
- nginx + Node relay（生产部署）

## 快速开始

```bash
# 安装依赖
npm --prefix app ci

# 本地开发（默认 http://127.0.0.1:5173/）
npm --prefix app run dev

# 生产构建（输出 app/dist）
npm --prefix app run build
```

本地开发时 `/api/` 默认代理到线上生产站点 `https://xnm.gzykzy.top/`，因此开发页直接展示真实片库、搜索、详情与播放数据，不依赖本地转发服务。局域网 HTTP 地址不是安全上下文，浏览器不会提供 `crypto.subtle`，项目内置了纯 JS AES 回退实现，通过 `http://192.168.x.x:5173/` 访问同样可用，无需额外跨域或 HTTPS 配置。需要指向本地或自建中转时，启动开发服务前设置 `XNM_API_TARGET`：

```bash
XNM_API_TARGET=http://127.0.0.1:8901 npm --prefix app run dev
```

## 构建与部署

### 静态站点

```bash
npm --prefix app run build
# 将 app/dist 部署到站点根目录，并把 /api/ 反向代理到 relay 服务
```

### Docker（推荐）

```bash
npm --prefix app run build
docker build -t xnm-cinema:latest -f Dockerfile .
docker run -d --name xnm-cinema --restart unless-stopped -p 127.0.0.1:18090:80 xnm-cinema:latest
```

容器内 nginx 负责静态资源与 `/api/` 转发，`deploy/relay.mjs` 负责上游连通性与重试；宿主机 nginx 做 HTTPS 终止。详见 [部署说明](deploy/README.md)。

### 桌面与移动端

`bash build.sh` 生成网页包与 Windows WebView2 程序；`bash package-all.sh` 额外构建 Android APK；`bash packaging/linux/build.sh` 生成 Ubuntu 24.04 amd64 Linux 安装包。构建产物位于 `release/`，不纳入 Git 版本管理。

## 验收

```bash
# 移动端 / 通用功能
node app/public-test.mjs

# PC 端布局与交互
node app/pc-test.mjs

# 可指定线上地址
BASE=https://xnm.gzykzy.top/ node app/pc-test.mjs
```

## 目录结构

| 路径 | 用途 |
| --- | --- |
| [app/src](app/src/) | React 页面、播放器、评论、片库与接口封装 |
| [app/public](app/public/) | 原版 logo、头像与本地海报 |
| [deploy](deploy/) | nginx、relay 与宿主机配置 |
| [desktop](desktop/) | Windows WebView2 宿主 |
| [mobile](mobile/) | Android WebView 壳 |
| [docs](docs/) | README 展示图 |
| [analysis](analysis/) | 原版界面截图与接口还原记录 |

## 自用说明

- 本项目是个人自用整理，去除了原版客户端中的广告与统计模块，仅用于个人学习、前端练习与自用观影，不提供任何商业服务。
- 不需要注册或登录，「我的」页展示的是本地固定头像与昵称；收藏、观看历史、设置与本地评论只保存在浏览器 `localStorage`，不会上传。
- 影片信息、搜索与播放地址来自第三方公开接口，可能随时失效。播放失败时可在详情页切换其他线路，或在分类页重新加载。
- 部署只需要一个静态站点和同源 `/api/` 转发，不依赖数据库；本地导入的片库与订阅同样只保存在当前浏览器。
- 请勿将本项目用于商业用途、公开传播或任何违法用途；通过第三方接口获取的内容请在 24 小时内删除。

## 数据与接口

原版接口的信封结构、AES 参数与线路解析流程记录在 [接口还原记录](analysis/live-api.md)。所有请求由浏览器直接发起，服务端 relay 不接触密钥与明文。

## Star 趋势

[![Star History Chart](https://api.star-history.com/svg?repos=OverfireWater/xnm-cinema&type=Date)](https://github.com/OverfireWater/xnm-cinema)

## 免责声明

本项目与「小柠檬」原开发方无任何关联，仅作为前端技术研究与个人自用示例。项目不托管、不存储任何影视资源，所有内容版权归原权利人所有。若相关接口或内容侵犯您的权益，请通过仓库 Issue 联系删除。

## License

[MIT](LICENSE) © 2026 xnm-cinema contributors
