<div align="center">

![青橘放映室标识](docs/qingju.png)

# 青橘放映室 · xnm-cinema

青橘放映室的影视聚合 Web 客户端：无广告、免登录，PC 与移动端自适应。搜索、分类、详情、线路切换、播放与评论浏览全部在浏览器内完成。

[![license 个人非商业](https://img.shields.io/badge/license-%E4%B8%AA%E4%BA%BA%E9%9D%9E%E5%95%86%E4%B8%9A-007ec6)](LICENSE) [![release](https://img.shields.io/github/v/release/OverfireWater/xnm-cinema?color=4c1&label=release)](https://github.com/OverfireWater/xnm-cinema/releases/latest) [![downloads](https://img.shields.io/github/downloads/OverfireWater/xnm-cinema/total?color=fe7d37&label=downloads)](https://github.com/OverfireWater/xnm-cinema/releases) [![GitHub stars](https://img.shields.io/github/stars/OverfireWater/xnm-cinema?label=GitHub%20stars&style=flat&color=007ec6)](https://github.com/OverfireWater/xnm-cinema/stargazers) [![Gitee Stars](https://gitee.com/kz_y/xnm-cinema/badge/star.svg?theme=dark)](https://gitee.com/kz_y/xnm-cinema/stargazers)

[Gitee 发行页](https://gitee.com/kz_y/xnm-cinema/releases/tag/v2.4.3-adfree) · [GitHub 发行页](https://github.com/OverfireWater/xnm-cinema/releases/tag/v2.4.3-adfree) · [个人非商业许可](LICENSE)

</div>

## 个人自用与免责说明

本项目仅供个人学习、研究与非商业自用，**不得用于任何商业用途**，详见[个人非商业许可](LICENSE)。

软件按「现状」提供：安装、升级、回滚、卸载与日常使用中出现的任何问题（包括数据丢失、播放失败、系统异常、第三方片源或接口变更、网络与系统授权失败），均由使用者自行承担，作者不提供技术支持、维护承诺或任何赔偿。请在使用前自行备份重要数据。

## 下载安装

`v2.4.3-adfree` 提供三个完整安装包。GitHub 与 Gitee 均可公开访问。上方下载量统计 GitHub Release 附件，星标按平台分别统计。

| 平台 | 版本 | Gitee | GitHub |
| --- | --- | --- | --- |
| Ubuntu 24.04 amd64 | 2.4.3-1 | [下载 DEB](https://gitee.com/kz_y/xnm-cinema/releases/download/v2.4.3-adfree/qingju_2.4.3-1_amd64.deb) | [下载 DEB](https://github.com/OverfireWater/xnm-cinema/releases/download/v2.4.3-adfree/qingju_2.4.3-1_amd64.deb) |
| Windows x64 | 2.4.3 | [下载安装程序](https://gitee.com/kz_y/xnm-cinema/releases/download/v2.4.3-adfree/qingju_2.4.3_windows_x64_setup.exe) | [下载安装程序](https://github.com/OverfireWater/xnm-cinema/releases/download/v2.4.3-adfree/qingju_2.4.3_windows_x64_setup.exe) |
| Android 8.0 及以上 | 原版去广告 | [下载 APK](https://gitee.com/kz_y/xnm-cinema/releases/download/v2.4.3-adfree/qingju_2.4.3_android_adfree.apk) | [下载 APK](https://github.com/OverfireWater/xnm-cinema/releases/download/v2.4.3-adfree/qingju_2.4.3_android_adfree.apk) |

发行页列出了三个安装包的 SHA-256，安装前可核对摘要。查看 [2.4.3 更新日志](CHANGELOG.md)。

- **Ubuntu** 在下载目录执行 `sudo apt install ./qingju_2.4.3-1_amd64.deb`。APT 会从系统软件源安装所需依赖，详见 [Linux 安装说明](packaging/linux/README.md)。
- **Windows** 在安装向导中选择目录。若缺少 WebView2，向导会联网安装。通过桌面或开始菜单启动，可从开始菜单或系统应用管理卸载。更新清单使用项目独立签名，安装程序未使用 Windows Authenticode 证书。
- **Android** 安装包是原版应用（包名 `com.jinrisyxj.measure.xnme`）的去除广告版本：广告分发入口被禁用，破解检测与退出逻辑已绕过，APK 体积与官方一致并保留原始证书文件。由于使用了项目自己的签名，与原版签名不同，需先卸载原版再安装。

## 桌面一键更新

Windows 和 Ubuntu 客户端默认在启动时检查新版，左下角「版本更新」可手动检查、停止检查或关闭启动检查。检查超过约 20 秒会提示超时并恢复按钮，可立即重试；检查期间不影响自动检查与手动检查互相阻塞。确认版本、更新内容和包大小后点击「下载并安装」，下载时可查看进度、速度与剩余大小，支持后台下载和取消。安装时应用会退出并自动重启，请先保存正在进行的工作。

桌面端从 GitHub 正式发行标签读取版本文件、更新日志和 Ed25519 签名清单，Gitee 为备用来源。安装前会核对签名和完整包 SHA-256。签名清单提供增量补丁且补丁明显小于整包时，客户端只下载差异并重建安装包，逐字节校验后再安装；补丁缺失、下载中断、重建或校验失败都会自动回退完整安装包。安装完成后会把当前版本安装包缓存为下一版的增量基线，基线目录位于用户缓存目录的 `qingju/updates/`。Windows 沿用原安装路径。Ubuntu 会先准备旧版恢复包，安装和必要的回退需按系统提示授权。更新不清除收藏、观看历史、搜索记录或设置。

## 界面预览

以下截图来自 2.4.2 的实际界面，2.4.3 的界面差异见更新日志。在线片库、海报和线路会随数据源变化。

### 桌面首页

顶部搜索栏支持搜索建议和历史记录，左侧可以切换分类、查看排行榜或进入「我的」。

![桌面首页的侧栏、搜索框和两排影视海报](docs/pc-home-2.4.2.jpg)

### 桌面详情

点击封面播放，在右侧切换线路或查看作品信息。向下滚动即可选集、浏览评论。

![仙逆详情页的播放封面、线路、作品信息和选集](docs/pc-detail-2.4.2.jpg)

### 移动端首页

手机使用顶部横向分类和底部导航。收藏、搜索记录和观看进度保存在当前设备，可在「我的」中查看观看历史。

![移动端首页的搜索、分类、三列海报和底部导航](docs/mobile-home-2.4.2.jpg)

## 开发与构建

前端使用 React、Vite 和 Ant Design。Linux 使用 GTK 4 与 WebKitGTK，Windows 使用 WebView2。Android 发行包基于原版 Flutter 应用（`samples/original.apk`）修改，详见 [Android 去广告说明](android/README.md)。

在仓库根目录安装前端依赖并启动开发服务。

```bash
npm --prefix app ci
npm --prefix app run dev
```

默认地址为 `http://127.0.0.1:5173/`。开发服务将 `/api/` 转发至已配置的站点，可通过 `XNM_API_TARGET` 指定自己的服务。详见 [部署说明](deploy/README.md)。

在 Ubuntu 24.04 amd64 上构建三个安装包需要 Go、JDK 17 或 21、NSIS、ImageMagick、7-Zip、dpkg、desktop-file-utils、Python 3、curl、zip 和 unzip。首次构建 Android 时会下载 SDK 组件，请保管好自己的签名密钥。详见 [Android 构建说明](mobile/README.md)。

```bash
bash package-all.sh
python3 verify-release.py
```

构建产物位于 `release/v<版本>-adfree/`。保留开发服务运行，在另一终端使用本机 Chrome 执行界面验收。

```bash
node app/public-test.mjs
node app/pc-test.mjs
node app/caption-test.mjs
node app/player-test.mjs
node app/update-test.mjs
```

详见 [桌面更新与发版验证](packaging/UPDATES.md)。

## 许可与素材

项目代码采用[个人非商业许可](LICENSE)：仅限个人学习、研究与非商业自用，使用风险由使用者承担，作者不提供支持或赔偿。2.4.2 及更早版本按 MIT 许可发布，已获得的授权继续有效。

青橘图标改自 Twitter 及其他贡献者的 [Twemoji Tangerine](https://github.com/twitter/twemoji/blob/master/assets/svg/1f34a.svg)，调整了颜色、枝叶并加入播放符号，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。截图中的影视海报及作品版权归各自权利人所有。
