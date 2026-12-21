# 青橘放映室 · Ubuntu 24.04 amd64

此通道面向 Ubuntu 24.04 的 GNOME/X11 桌面。只发行 `.deb` 安装包。GTK 4 窗口使用系统 WebKitGTK 6.0 和 GStreamer，窗口内的前端及独立 Go 服务来自同一构建。安装后从应用菜单打开“青橘放映室”，或以普通用户执行 `qingju`。

## 安装与卸载

从发行页下载完整安装包，将以下示例中的版本号替换为目标版本，在下载目录执行命令并对照发行页的 SHA-256。`--no-install-recommends` 保留全部必要依赖，省去非必需的推荐软件。首次安装需要能访问 Ubuntu 软件源并启用 Universe。

```bash
sha256sum qingju_2.4.3-1_amd64.deb
sudo apt install --no-install-recommends ./qingju_2.4.3-1_amd64.deb
qingju
```

确认 APT 提示中的依赖变更后继续。请使用普通用户启动应用。卸载用 `sudo apt remove qingju`，保留用户资料。关闭主窗口或使用 Ctrl+Q 会退出程序并关闭本地服务。Alt+方向键左、右分别返回和前进。

## 桌面更新与恢复

应用内更新要求当前版本和新版均有对应的已签名完整安装包。缺少旧版签名材料时，请退出程序并用 APT 手动升级。SHA-256 文件仅用于核对下载内容。

更新器复核两个包的签名、软件包名称、架构和版本，在原窗口退出后通过 PackageKit 安装。请在当前桌面会话的 polkit 提示框中确认操作。取消安装授权会停止更新。窗口始终以原用户身份启动，更新器不会清除 WebKit 用户资料。

新版启动后，更新器最多等待 60 秒确认页面就绪。若新版未就绪，将请求系统恢复升级前的版本。部分后端不支持本地降级，此时可能再次显示管理员授权框。恢复助手仅接收本次升级前的青橘签名包，要求升级记录与仍在运行的旧更新进程一致，记录在 20 分钟后失效。取消恢复授权后，可在图形提示中选择「重试恢复」。旧版安装包保留在 `${XDG_CACHE_HOME:-$HOME/.cache}/qingju/updates/rollback-版本号/`。

## 存储与排查

- 程序安装在 `/usr/lib/qingju` 和 `/usr/share/qingju`，命令入口为 `/usr/bin/qingju`。菜单和图标 ID 为 `top.gzykzy.QingJu`。
- 窗口偏好位于 `${XDG_CONFIG_HOME:-$HOME/.config}/qingju`，WebKit 用户资料位于 `${XDG_DATA_HOME:-$HOME/.local/share}/qingju`，缓存位于 `${XDG_CACHE_HOME:-$HOME/.cache}/qingju`。清理资料会影响历史、收藏与本地数据。
- 本机服务只监听 `127.0.0.1:38157`。若冲突，请先退出占用该端口的应用，再重新启动。应用菜单重复打开会唤起已有窗口。
- 在线片库、封面和示例视频按需加载，依赖网络。解码使用 `gstreamer1.0-libav` 与 `gstreamer1.0-plugins-bad` 等系统软件包。画中画仅在内核支持时显示。

## 开发与发行

在项目根目录执行 `bash packaging/linux/build.sh`。默认读取 `version.txt` 并添加 Debian 修订号 `-1`，输出到 `release/linux/ubuntu-24.04/amd64/<版本>/`。可使用 `QINGJU_VERSION=2.4.3-1` 指定包版本，使用 `QINGJU_OUT` 指定独立输出位置。

默认采用 `zstd` 六级压缩，提高相邻版本间可复用的数据比例。需要原有的 `xz` 六级压缩时可设置 `QINGJU_DEB_COMPRESS=xz`。两种方式解包后的内容一致，切换压缩方式时首次更新通常需要下载整包。

构建需要项目的 Node 依赖、Go、dpkg-deb、desktop-file-utils 和 librsvg2-bin。构建脚本用 `rsvg-convert` 从青橘 SVG 直接渲染 16、24、32、48、64、128、256、512 像素的 PNG，连同可缩放的 SVG 安装到 `/usr/share/icons/hicolor/` 下对应的 `apps` 目录。安装、升级与移除时会尝试刷新 GTK 图标缓存，刷新失败不会中断包管理器。前端输出使用临时目录，不会覆盖 Web 端的构建目录。

开发测试可设置 `QINGJU_TEST_PUBLIC_KEY` 为临时公钥的单行 base64 文本，并显式设置发行目录之外的 `QINGJU_OUT`。仅在隔离测试时使用这类包。

- `(cd desktop && go test -race ./cmd/qingju ./internal/linuxupdate)` 验证本地服务、事务和窗口健康检查。有 `dbus-daemon` 时额外启动临时总线验证 PackageKit 的消息与授权结果。
- 在具备 root 权限的隔离 Ubuntu 构建环境运行 `bash packaging/linux/test-root.sh OLD.deb NEW.deb`。测试需安装 ImageMagick、gtk-update-icon-cache 和 hicolor-icon-theme。脚本把本机的 hicolor 主题索引、维护脚本和触发器打包进临时根目录，使用 `dpkg --root` 依次安装旧版、升级、回退、再次升级。它会跳过桌面运行库的依赖检查，逐步校验桌面入口、图标尺寸和缓存、软件包摘要、窗口配置与 WebKit 测试资料。图形授权需要另行在有桌面会话的测试机验证。
- 最近一次结果保存在 `${XDG_CONFIG_HOME:-$HOME/.config}/qingju/update/result`。
