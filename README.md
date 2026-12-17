# 柠檬放映室

本仓库包含小柠檬 2.2.1 的本地分析、Android 广告剥离实验和独立 React 放映客户端。两个桌面与网页发行物共享一次 Vite 构建。Android 保留原 Flutter 业务二进制。React 版采用独立片库，未接入原版账号、片库或私有播放协议。

## 本机开发

```bash
npm --prefix app ci
npm --prefix app run dev
```

开发机已运行 Vite，局域网地址为 http://192.168.1.14:5173/ 。同一台机器使用 http://127.0.0.1:5173/ 。已有服务运行时无需重复启动。Vite 只从 app 目录提供内容。只在受信任的局域网内运行开发服务。

## 使用方式

从「首页」播放内置预告片。在「添加」中粘贴 HTTP(S) 直链，选择本地视频或导入 JSON、M3U。M3U8 直播或点播清单直接粘贴播放地址。远程 HLS 需源站允许浏览器跨域加载。以下两集使用开发服务自带的片段，其他设备需要把主机替换为开发机地址。

```json
[
  {"title":"动画预告合集","genre":"动画","episodes":[
    {"name":"辛特尔","url":"http://192.168.1.14:5173/media/sintel.mp4"},
    {"name":"大雄兔","url":"http://192.168.1.14:5173/media/bunny.mp4"}
  ]}
]
```

收藏、导入的地址和播放进度保存在当前来源的 localStorage。避免保存带密钥的 URL。本地视频需要在重启后重新选择。分集列表按顺序连播。浏览器的远程播放和画中画取决于设备支持。亮度调节作用于视频画面。支持跨域的 HTTP 文件使用内存下载，单文件上限 256 MiB，暂停后可在当前播放窗口恢复。服务端需要支持 Range，跨域时还需暴露 Content-Range。关闭播放器即终止任务。HLS、后台下载队列及完整 DLNA 发现没有等价实现。

## 构建与验证

验证环境包含 Node.js 24、Go 1.27、zip、Chrome 和 Linux x64。进入仓库根目录运行。

```bash
bash build.sh
npm --prefix app test
npm --prefix app run media
```

构建生成 [网页包](release/xnm-web.zip) 和 [Windows x64 程序](release/xnm-win-x64.exe)。网页包解压后部署在静态站点根目录，支持媒体 Range 请求的服务器体验更好。Windows 程序使用系统 Microsoft Edge WebView2 Runtime，内嵌资源通过 127.0.0.1:38157 提供。端口冲突时使用临时端口，此时本地存储独立。EXE 未做 Authenticode 签名。两组浏览器测试默认针对 5173，指定 APP_URL 可以检查其他部署。第二组依赖外部 HLS 源。

## Android

**重签测试 APK 启动后会退出。** 当前可用方式为原签名包配合域名过滤。将 [15 项域名](android/ads.txt) 加入本地 DNS 拒绝列表，或在支持 AdGuard 格式的 DNS 过滤器中导入 [规则](release/xnm-adguard.txt)。也可使用 [hosts 格式](release/xnm-hosts.txt)。只选一种格式，尽可能仅对小柠檬启用。重启应用后检查首页和播放。删除该组规则即可恢复。实测采用 hosts 映射，AdGuard 格式由相同列表转换，尚未单独实测。

[分析报告](analysis/report.md) 记录原包来源和技术细节。安装包、签名材料、模拟器、临时目录及发行物均排除在 Git 外。重新构建时将原始 APK 放到 samples/original.apk，脚本会核对固定 SHA-256。在 Linux x64 上使用 JDK 21、Python 3、OpenSSL、curl 和 unzip 运行。

```bash
bash android/setup.sh
bash android/build.sh
python3 android/channels.py
```

首次构建时本地自动创建测试密钥，保存在 tools 中。测试包与原包同名但签名不同，使用独立空白设备测试。请勿为覆盖安装而清空常用设备数据。保留同一测试密钥才能进行后续覆盖更新。

## 目录索引

| 路径 | 用途 |
| --- | --- |
| [analysis](analysis/) | 静态证据、原包与测试包对比、界面截图 |
| [android](android/) | APK 变换、依赖闭包、签名与模拟器检查 |
| [app/src](app/src/) | React 页面、片库解析、播放器和下载逻辑 |
| [desktop](desktop/) | 单一 Windows WebView2 宿主和资源服务器 |
| [build.sh](build.sh) | 同一套网页资产生成两个发行物 |

界面使用 Ant Design 6、Ant Design Icons 和 Video.js 10 官方 React 组件。主题由 ConfigProvider 配置。播放引擎使用 HTML5 和按需加载的 hls.js。没有广告 SDK 或统计 SDK。访问远程媒体时，媒体服务器会收到常规网络请求。

## 媒体署名

[Sintel](https://media.w3.org/2010/05/sintel/trailer.mp4)、[Big Buck Bunny](https://media.w3.org/2010/05/bunny/trailer.mp4) 预告片及截图、[Tears of Steel](https://mango.blender.org/) 截图由 Blender Foundation 制作，使用 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。截图有裁切，首页辛特尔横幅做了水平翻转。在线正片由 W3C 和 Unified Streaming 示例媒体服务提供，实际可用性取决于源站。
