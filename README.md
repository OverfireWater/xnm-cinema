# 小柠檬复刻版 2.2.1-r2

以原版小柠檬 Android 客户端为样本的复刻实现：界面按原版首页、搜索、详情、排行榜、我的重做，搜索与详情直接走原版加密接口，播放使用原版 7 条线路（含 4 条加密解析线路）。加解密、线路解析全部在浏览器/WebView 内完成，服务端只做透明转发。

线上地址：**https://xnm.gzykzy.top/**（页脚固定展示备案号 蜀ICP备2023033701号）。

| 交付物 | 说明 |
| --- | --- |
| [Android 8 及以上](release/xnm-mobile.apk) | 独立包名 org.xnm.cinema。启动后加载线上站点，搜索、详情、播放与原版一致；断网回退到内置静态资源。 |
| [网页生产包](release/xnm-web.zip) | 解压部署到站点根目录，需要同源 `/api/` 转发（见 [部署说明](deploy/README.md)）。 |
| [Windows x64](release/xnm-win-x64.exe) | 内嵌网页资源并通过 127.0.0.1:38157 提供，`/api/` 由内置反向代理转发到线上站点。依赖 WebView2 Runtime。 |
| [自托管服务](release/xnm-sync.zip) | 可选的同步服务，与片库播放无关。 |

## 原版复刻范围

- 首页：顶部渐变搜索栏、分类横滑、使用手册横幅、热门连续剧/站内可播/电影等分区海报墙。
- 搜索：独立搜索页，原版片库实时搜索，带骨架屏加载态、搜索历史、热门搜索、分页加载；不再混入本机片库结果。
- 首页货架：电影/电视剧/综艺/动漫/儿童/短剧/直播七类，分类页支持最新/最热/好评排序与分页，全部为站内可播内容，不再含任何平台外链。
- 详情：顶部 16:9 内嵌播放器（点击唤出控制层：播放/上下集/进度条/选集/换源/倍速/全屏/锁定，加载失败时居中提示并提供换源与重试），视频/讨论切换，选集只露出 3 个、点标题弹出完整面板，换源/下载/收藏/分享，作品信息与剧情简介。
- 讨论：接入评论接口（置顶、分页、楼中楼回复、点赞、举报），底部输入框发布评论、支持回复指定评论。
- 我的：渐变头部、未登录头像、观看历史入口、常用功能（收藏/下载/设置）。
- 备案号位于主内容区底部、底部 Tab 栏之上，随页面滚动。
- 观看记录：按今天/昨天/本周/更早分组，记录集数、观看时间点、总时长、线路，支持单条删除、清空和断点续播。
- 全站底部固定备案号，不随页面滚动跳动。

原版接口、信封解析与线路对应关系见 [接口还原记录](analysis/live-api.md)。专线②（NBY）源站分段仍返回占位图，原版 App 同样提示视频加载失败。

| 交付物 | 使用方式 |
| --- | --- |
| [Android 8 及以上](release/xnm-mobile.apk) | 安装独立 APK，包名 org.xnm.cinema，仅声明网络权限。推荐更新系统 WebView。 |
| [网页生产包](release/xnm-web.zip) | 解压并通过 HTTP(S) 部署到站点根目录。 |
| [Windows x64](release/xnm-win-x64.exe) | 依赖 Microsoft Edge WebView2 Runtime。已验证 PE 与内嵌文件，尚未实机运行。 |
| [自托管服务](release/xnm-sync.zip) | [部署说明](sync/README.md)。Node.js 24 和 SQLite，默认关闭。 |

[Android 首页](analysis/android-home.png) · [播放](analysis/android-play.png) · [画中画](analysis/android-pip.png) · [浏览器](analysis/home.png) · [移动网页](analysis/mobile.png) · [校验文件](release/SHA256SUMS)

## 《仙逆》原版播放源

已从原版运行内存恢复《仙逆》(2023) 完整 171 集、两条原版线路（lzm3u8 / ffm3u8），搜索“仙逆”可直接播放并切换选集。原版业务接口与加密封装分析见 [接口提取报告](analysis/api-extraction.md)。

## 使用手册

首页按热门连续剧、站内可播、电影、综艺、动漫、儿童、纪录片和直播分区展示。首版 13 个站内节目基础上新增 23 部中文影片与动画，共 36 个站内节目（含预告片、两路直播）。另外 552 项为外部节目索引，其中 551 项指向平台节目页，1 项为平台搜索入口。点击分类或数量打开分页列表，可选择「仅站内播放」。[数据来源与更新](catalog/README.md)。远程可用性取决于源站和所在网络。两个内置预告片可立即离线播放。通过「添加」导入 JSON 或 M3U、选择本地文件、添加点播直链、直播或网络订阅。网络订阅可以在「我的片库」手动刷新，按首条 URL 合并，保留原有节目。扩展 M3U 中时长为 -1 的频道标记为直播。

下例可保存为 JSON 文件导入。sources 支持最多 20 条可切换的直链，第一条播放失败后自动尝试下一条。单集也可只填 url。直播设置 live 为 true。

```json
[{"title":"大雄兔","genre":"动画","episodes":[{"name":"预告片","sources":[{"name":"在线播放","url":"https://media.w3.org/2010/05/bunny/trailer.mp4"},{"name":"局域网","url":"http://192.168.1.14:5173/media/bunny.mp4"}]}]}]
```

「我的」可查看历史、收藏、缓存、片库和播放偏好。收藏、播放记录、排行、地址和本机评论保存在当前来源。本地文件重启后要重新选择。远程视频和订阅受跨域与 HTTPS 混合内容策略限制，片单中请勿存入私密链接。直播没有进度、缓存和下载。

「下载」保存普通媒体文件，安卓网络直链使用系统 DownloadManager，Web/桌面跨域文件在内存中处理，上限 256 MiB。另一个入口「离线缓存」按块存储到 IndexedDB，可关闭播放器后继续工作，在「我的下载」暂停、继续、删除或离线播放。页面关闭会中断传输，重新打开后可手动继续。服务器不支持 Range、缺少验证标头或跨域限制可能需要从头下载。浏览器和系统可回收缓存。不支持加密媒体、HLS 离线打包、原生 DLNA 搜索或原站会员服务。投屏取决于浏览器 Remote Playback 支持。

## 本机开发

```bash
npm --prefix app ci
npm --prefix app run dev
```

开发机已运行 Vite，局域网地址为 http://192.168.1.14:5173/ 。同一台机器使用 http://127.0.0.1:5173/ 。已有服务运行时无需重复启动。Vite 只从 app 目录提供内容。只在受信任的局域网内运行开发服务。

## 构建与验证

验证环境包含 Node.js 24、Go 1.27、zip、Chrome 和 Linux x64。进入仓库根目录运行。

```bash
# 仅 Web 与桌面使用 bash build.sh。三端需要 JDK 21、OpenSSL 和 Android 构建工具，脚本自动获取工具与创建本地签名。
bash package-all.sh
python3 verify-release.py
npm --prefix app test
npm --prefix app run sync-test
npm --prefix app run extended
npm --prefix app run media
```

构建生成 [网页包](release/xnm-web.zip) 和 [Windows x64 程序](release/xnm-win-x64.exe)。网页包解压后部署在静态站点根目录，支持媒体 Range 请求的服务器体验更好。Windows 程序使用系统 Microsoft Edge WebView2 Runtime，内嵌资源通过 127.0.0.1:38157 提供。端口冲突时使用临时端口，此时本地存储独立。EXE 未做 Authenticode 签名。浏览器测试默认针对 5173，指定 APP_URL 可以检查其他部署。媒体和直播测试依赖外部源。

## 原始小柠檬 APK 逆向实验（与新手机端独立）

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

地球纪录片与海报来自 [NASA Image and Video Library](https://images.nasa.gov/)，保留原文标题与媒体标识。直播由 DW 和 Al Jazeera 的线上播放源提供。客户端不代表以上机构。


[Sintel](https://media.w3.org/2010/05/sintel/trailer.mp4)、[Big Buck Bunny](https://media.w3.org/2010/05/bunny/trailer.mp4) 预告片及截图、[Tears of Steel](https://mango.blender.org/) 截图由 Blender Foundation 制作，使用 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。截图有裁切，首页辛特尔横幅做了水平翻转。在线正片由 W3C 和 Unified Streaming 示例媒体服务提供，实际可用性取决于源站。
