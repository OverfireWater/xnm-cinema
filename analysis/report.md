# 小柠檬 Android 2.2.1 分析

## 样本和边界

从[下载站](https://xnmzj.com/)渲染出的[蓝奏云目录](https://wwbqr.lanzoue.com/b00v0fg5nc)找到[安装包](https://wwbqr.lanzoue.com/iCXqE4dkx81a)。包名 `com.jinrisyxj.measure.xnme`，版本号 121，最低 API 24，目标 API 36。原包 SHA-256 为 `40e46dffad93fd21f02c5828de637b71ef95235a1101851ffaed98506f64e4ad`。[原包签名](signature.txt)通过 APK v2 验证。签名证明样本完整性，证书主体本身不足以识别运营者。

## 运行组成和调用逻辑

5 个 DEX 包含 Flutter Android 嵌入层、原生插件、广告与统计库。armeabi-v7a 和 arm64-v8a 各带 `libflutter.so` 引擎和 `libapp.so` 业务 AOT 代码。Flutter 资源中还有约 1.6 MiB 的二进制 YAML 后缀文件，内容未按明文配置解析。注册器包含 [21 个插件](plugins.json)。[原生通道](channels.json)来自反汇编中的字符串，按类名索引。

| 功能 | 样本证据及行为 |
| --- | --- |
| 启动 | MainActivity 继承 FlutterActivity，onCreate 调用父类后执行友盟 preInit。GeneratedPluginRegistrant 绑定方法通道与平台视图。 |
| 播放 | g1/b 注册 flutter_player_av 的 methods、events 和 player_view。按 playerId 创建与销毁实例，open 接受 url、filePath、headers、startMs。原生播放器支持 seek、倍速、画面适配并回传 MEDIA3_ERROR。 |
| 下载 | q0/d 负责 enqueue、pause、resume、retry、cancel 与 remove。任务含 URL、附加 URL、请求头、目录和文件名，通过 dispatcher_channel 回传 task_id 和进度。清单声明前台下载服务。 |
| 投屏 | b0/b 在 flutter_dlna 初始化和启动发现，onDevices 回报设备，playUrl 接受 deviceId、url、title，onPlayResult 回报状态。局域网发现与浏览器 Remote Playback 能力有差异。 |
| 画中画及设备 | g0/h 检测 PiP 能力并配置比例与操作按钮。a0/a 管理屏幕亮度、音量、常亮、磁盘空间。 |
| 状态 | 存在 shared_preferences 和 sqflite，可提供键值与关系存储。未取得原应用业务表结构。 |
| 签名 | h0/a 暴露 getSign 和 getCodePath。重签会改变证书，尚无证据说明所有远程服务对该变更的处理方式。 |

## 网络与遥测

[域名清单](hosts.json)统计 DEX、SO 和 JSON 中 HTTP(S) 文本出现次数，包含文档和未走到的代码。这些数字不代表连接次数。媒体请求可携带独立请求头。原生下载、WebView、外部浏览器和局域网投屏均能产生不同的网络活动。

| 线索 | 解释 |
| --- | --- |
| sf3-fe-tos.pglstatp-toutiao.com、p1-lm.adkwai.com、tm.sigmob.cn | 广告与素材相关候选域名 |
| toblog.ctobsnssdk.com、ulogs.umeng.com、cnlogs.umeng.com | 日志与统计候选端点 |
| UMConfigure.preInit、y/a 的 UMConfigure.init、libumeng-spy.so | 启动有预初始化调用，另有 Flutter 统计初始化接口。仅凭库名不能判断采集内容。 |
| SLSContentProvider、libsls_producer.so | 包含阿里云日志生产组件，实际项目名和上传字段未确认。 |
| 设备信息、网络状态、电量、AD_ID、OAID 相关声明 | 存在访问信号的能力。授权、实际读取与上传需分别验证。 |

## 权限与安全

[权限对照](permissions.json)共 27 项，包含签名权限和一项拼写错误的 `android.permissio.WRITE_EXTERNAL_STORAGE`。另有正确拼写的外部存储权限。声明与操作系统实际授予的权限存在区别。位置、电话状态、应用列表、广告标识与安装未知来源应用应逐项审查。Android 版本、运行时授权和分区存储都会影响行为。

[组件列表](components.json)含 136 个 Activity、21 个 Service、16 个 Provider、11 个 Receiver 及 1 个别名。8 项显式 exported=true，包含入口、系统调度、诊断接收器和第三方授权跳转。是否有调用权限限制须逐项核实。原清单允许明文流量与备份，声明旧存储模式并关闭 WebView Safe Browsing。建议优先启用 HTTPS 和 WebView 浏览保护、限制备份内容、移除非必要安装权限并按功能申请权限。这些配置属于暴露面，未证实实际数据泄漏。

## 广告剥离

插件 flutter_advert_channel 在 i0/a 上使用 flutter_network_channel，按 init、channel、rewardVideo、interstitial 和 fullVideo 分发。j0/a 另注册 SplashAdView 与 NativeAdView。归属涉及四象聚合、穿山甲、优量汇、快手、百度、BeiZi、Sigmob 和 Windmill。

[处理脚本](../android/prepare.py)复制解包目录，移除相关清单注册、内嵌广告 JAR、原生库及素材。保留 Flutter 通道和原生视图注册，向展示请求发送 onError，避免调用删掉的 SDK。没有模拟观看奖励，依赖广告激励的功能可能不可用。原始清单中 166 个入口被删除，保留 19 个。权限声明降至 16 项。友盟、SLS、原版存储和网络配置仍保留在 Android 测试包中。

[依赖分析](../android/dependencies.py)对原始与派生 Smali 建图，递归补回 Flutter 和其他保留类直接或间接依赖的 26 个共用类，移除不再连通且引用已删类的残余代码。类总数从 35,814 降至 17,058。反射和动态加载不受静态闭包保证。详见[依赖对照](dependencies.json)、[原生库对照](compare.json)和[本地测试签名](test-signature.txt)。两个包的 ARM64 业务库哈希相同。签名验证与静态检查不代表运行时功能全部通过。

## Android 11 模拟器运行对照

模拟器为 x86_64 Google APIs API 30，ARM64 翻译层遇到不支持的 SIMD 指令，原版触发 SIGILL。改用原包自带的 armeabi-v7a 后启动成功。以下测试均在这一架构进行。

| 构建或条件 | 运行表现 |
| --- | --- |
| 官方原签名包 | 首屏加载后出现[全屏插屏](interstitial.png) |
| 仅用本地测试证书重新签名 | 冷启动后进程以 0 退出 |
| 删除广告相关组件并用相同测试证书重签 | 安装成功，冷启动后进程以 0 退出。保留为实验样本，不可作为可用版本分发 |
| 原签名包配合 15 个域名的 hosts 过滤 | 本次复测没有看到同类插屏，仍显示官方提醒。关闭提醒后可查看[首页](original.png)、[排行榜](ranking.png)、[个人中心](profile.png)，[开始播放](play.png)后[画面推进](later.png)，可[切换第二集](episode.png) |

[退出记录](launch.txt)显示两份重签样本行为一致。更换签名就足以复现退出，具体检查位置和全部触发条件未确认。模拟器临时 hosts 映射已卸载。过滤依赖广告域名，原版 SDK 仍在，动态域名、同域广告和激励功能可能受影响。

[基线 DNS](dns-baseline.txt)与[过滤后 DNS](dns-filtered.txt)来自模拟器网络抓包，取 UTC 11:08:00–11:09:30 和 11:12:40–11:14:36 两个观察窗口。含系统服务，缓存和交互差异会影响结果。基线观察到 sdk.e.qq.com、sdk.beizi.biz、tm.sigmob.cn 等请求。过滤后仍可见 htls.umeng.com，播放时可见 appjx002.com 和 toutiaovod.com 的子域。DNS 只表明域名解析活动，不揭示 HTTPS 正文，也不能证明具体上传字段或账号请求逻辑。

## 第一版重构覆盖与差异

[桌面界面](home.png)和[移动界面](mobile.png)使用 Ant Design 和 Video.js 官方组件。保留首页、排行榜、我的三处导航，周榜、月榜、总榜以本机播放记录计算。与原版相比，独立客户端采用深色主题和本地数据，未同步原版片库、直播频道、云端排名、帐号、评论弹幕、消息和线路解析。Chromium 测试覆盖本地视频、分集、HTTP、HLS、下载、搜索、收藏、续播和排行。Windows 文件验证了 PE 架构和网页资源一致性，仍需 Windows 环境实机启动验证。

## 三端独立客户端 1.0 复测

后续加入独立 Android 包、直播、分集进度、线路切换与失败回退、持久缓存、单集弹幕讨论、共享讨论与自托管同步服务。原版账号及原版片库没有接入。安卓版本采用独立包名，实测应用首页、内置视频播放和系统画中画。浏览器生产版通过本地与网络播放、离线缓存重载后断网播放、DW 与 Al Jazeera 直播、NASA 视频、下载、收藏、周月总榜页面切换和双账号隔离测试。Windows x64 仅检查 PE 架构和全部 19 项内嵌资源。详见[使用说明](../README.md)及[移动端验证记录](../mobile/README.md)。
