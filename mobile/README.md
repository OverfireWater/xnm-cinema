# Android WebView 宿主

在项目根目录先执行 `npm --prefix app run build`，再执行 `bash mobile/build.sh`。脚本读取现有 `app/dist`、`app/node_modules/.bin/esbuild`、`tools/build.zip`、`tools/local.jks` 和 `tools/pass`。需要 JDK 17 或 21、Linux x86_64、Python 3、curl、zip 和 unzip。首次构建下载 Google platform-35_r02，校验 android.jar 的 SHA-256。所有构建中间文件均在 mobile/.build。产物为 `release/qingju_2.4.1_android_adfree.apk`，包名 `org.xnm.cinema`，最低 API 26，目标 API 35。请保留签名密钥以供更新。

```sh
# AVD 未启动时，从 xnm 根目录运行一次。原脚本会重写 emulator.log 和 network.pcap。
bash tools/start.sh
# 等待 Android 启动完成后执行
tools/sdk/platform-tools/adb -s emulator-5574 install -r release/qingju_2.4.1_android_adfree.apk
tools/sdk/platform-tools/adb -s emulator-5574 shell am start -W -n org.xnm.cinema/.MainActivity
```

宿主从 APK 加载内置页面、脚本、图片和示例视频，在线接口通过站点 HTTPS 来源请求，禁用直接文件访问，通过系统文件选择器读取用户选择的视频或播放列表。UA 后缀为 `XNMMobile`。返回键先退出 HTML 全屏，再调用 `window.xnmBack()`。APK 内视频通过 MediaStore 保存到下载目录，API 26–28 弹出另存为。网络视频直链交给系统 DownloadManager。HLS 直播及 Blob 链接不作为单文件下载。网络播放受设备编码器、证书、混合内容策略和源站限制。未加入广告、分析 SDK 或通用 JavaScript 桥。

## 历史模拟器回归记录

在 xnm AVD 的 Android 11 / WebView 83.0.4103.106 上测试。调试构建验证了《钢铁之泪》在线 HLS 播放进度、内置《辛特尔》MP4 播放、全屏及两级返回。测试 `bytes=100-199` 得到 HTTP 206 和对应 100 字节。系统文件选择器选中下载的视频后，在本地片库打开 Blob 播放，时长 52.209 秒，readyState 为 4。正式构建验证 v2/v3 签名、对齐、覆盖安装、首页、播放和下载。下载的 sintel.mp4 与源文件 SHA-256 均为 `b670602fa00934ca27c4351bb0efe7ea7a07fae57284e44226025eeed7c51254`。

旧版 WebView 不支持播放器 CSS 分层时使用 Chromium 自带控件。首次启动可能需要数秒渲染。未覆盖实体设备、较新 Android 的系统栏行为、API 26–28 另存为、所有外部直链和多选文件流程。
