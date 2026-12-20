<div align="center">

![青橘放映室标识](docs/qingju.png)

# 青橘放映室 · xnm-cinema

青橘放映室的影视聚合 Web 客户端：无广告、免登录，PC 与移动端自适应。搜索、分类、详情、线路切换、播放与评论浏览全部在浏览器内完成。

![version v2.4.1-adfree](docs/version-2.4.1.png)

[Gitee 发行页](https://gitee.com/kz_y/xnm-cinema/releases/tag/v2.4.1-adfree) · [GitHub 发行页](https://github.com/OverfireWater/xnm-cinema/releases/tag/v2.4.1-adfree) · [MIT 许可](LICENSE)

</div>

## 下载安装

`v2.4.1-adfree` 提供三个完整安装包。两个仓库均为私有仓库，请先登录有访问权限的账号。青橘放映室本身免登录。

| 平台 | 版本 | Gitee | GitHub |
| --- | --- | --- | --- |
| Ubuntu 24.04 amd64 | 2.4.1-1 | [下载 DEB](https://gitee.com/kz_y/xnm-cinema/releases/download/v2.4.1-adfree/qingju_2.4.1-1_amd64.deb) | [下载 DEB](https://github.com/OverfireWater/xnm-cinema/releases/download/v2.4.1-adfree/qingju_2.4.1-1_amd64.deb) |
| Windows x64 | 2.4.1 | [下载安装程序](https://gitee.com/kz_y/xnm-cinema/releases/download/v2.4.1-adfree/qingju_2.4.1_windows_x64_setup.exe) | [下载安装程序](https://github.com/OverfireWater/xnm-cinema/releases/download/v2.4.1-adfree/qingju_2.4.1_windows_x64_setup.exe) |
| Android 8.0 及以上 | 2.4.1 无广告版 | [下载 APK](https://gitee.com/kz_y/xnm-cinema/releases/download/v2.4.1-adfree/qingju_2.4.1_android_adfree.apk) | [下载 APK](https://github.com/OverfireWater/xnm-cinema/releases/download/v2.4.1-adfree/qingju_2.4.1_android_adfree.apk) |

发行页列出了每个文件的 SHA-256。安装前请核对摘要，更新时先退出旧版。

- **Ubuntu** 在下载目录执行 `sudo apt install ./qingju_2.4.1-1_amd64.deb`。APT 会从系统软件源安装所需依赖，详见 [Linux 安装说明](packaging/linux/README.md)。
- **Windows** 运行安装向导，在开始菜单打开「青橘放映室」。应用依赖 Microsoft Edge WebView2 运行时。本版安装程序未签名，已检查安装包及内置的 x64 程序，尚未在 Windows 实机验收。
- **Android** 打开 APK 并按系统提示安装。包名为 `org.xnm.cinema`，建议更新系统 WebView。已在 Android 11 模拟器上验证安装和启动。

## 界面预览

以下截图来自 2.4.1 的实际界面。在线片库、海报和线路会随数据源变化。

### 桌面首页

顶部搜索栏支持搜索建议和历史记录，左侧可以切换分类、查看排行榜或进入「我的」。

![桌面首页的侧栏、搜索框和两排影视海报](docs/pc-home-2.4.1.jpg)

### 桌面详情

点击封面播放，在右侧切换线路或查看作品信息。向下滚动即可选集、浏览评论。

![仙逆详情页的播放封面、线路、作品信息和选集](docs/pc-detail-2.4.1.jpg)

### 移动端首页

手机使用顶部横向分类和底部导航。收藏、搜索记录和观看进度保存在当前设备，可在「我的」中查看观看历史。

![移动端首页的搜索、分类、三列海报和底部导航](docs/mobile-home-2.4.1.jpg)

## 开发与构建

前端使用 React、Vite 和 Ant Design。Linux 使用 GTK 4 与 WebKitGTK，Windows 使用 WebView2，Android 使用系统 WebView。联网片库与播放依赖接口服务和第三方数据源。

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

构建产物位于 `release/v2.4.1-adfree/`。保留开发服务运行，在另一终端使用本机 Chrome 执行界面验收。

```bash
node app/public-test.mjs
node app/pc-test.mjs
node app/caption-test.mjs
```

## 许可与素材

项目代码采用 [MIT 许可](LICENSE)。青橘图标改自 Twitter 及其他贡献者的 [Twemoji Tangerine](https://github.com/twitter/twemoji/blob/master/assets/svg/1f34a.svg)，调整了颜色、枝叶并加入播放符号，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。截图中的影视海报及作品版权归各自权利人所有。
