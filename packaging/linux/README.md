# 青橘放映室 · Ubuntu 24.04 amd64

此通道面向 Ubuntu 24.04 的 GNOME/X11 桌面。只发行 `.deb` 安装包。GTK 4 窗口使用系统 WebKitGTK 6.0 和 GStreamer，窗口内的前端及独立 Go 服务来自同一构建。安装后从应用菜单打开“青橘放映室”，或以普通用户执行 `qingju`。

## 安装与卸载

下载完整安装包，在下载目录执行以下命令，并对照发行页的 SHA-256。`--no-install-recommends` 保留全部必要依赖，省去非必需的推荐软件。首次安装需要能访问 Ubuntu 软件源并启用 Universe。

```bash
sha256sum qingju_2.4.1-1_amd64.deb
sudo apt install --no-install-recommends ./qingju_2.4.1-1_amd64.deb
qingju
```

检查文件摘要后，确认 APT 提示中的依赖变更再继续。摘要只用于校验文件完整性，当前发行包未接入正式签名发布服务。不要使用 sudo 启动应用。

退出程序后通过 APT 安装更高版本即可升级。卸载用 `sudo apt remove qingju`，保留用户资料。应用不设置开机启动。关闭主窗口或使用 Ctrl+Q 会退出程序并关闭本地服务。Alt+方向键左、右分别返回和前进。

## 存储与排查

- 程序安装在 `/usr/lib/qingju` 和 `/usr/share/qingju`，命令入口为 `/usr/bin/qingju`。菜单和图标 ID 为 `top.gzykzy.QingJu`。
- 窗口偏好位于 `${XDG_CONFIG_HOME:-$HOME/.config}/qingju`，WebKit 用户资料位于 `${XDG_DATA_HOME:-$HOME/.local/share}/qingju`，缓存位于 `${XDG_CACHE_HOME:-$HOME/.cache}/qingju`。清理资料会影响历史、收藏与本地数据。
- 本机服务只监听 `127.0.0.1:38157`。若冲突，请先退出占用该端口的应用，再重新启动。应用菜单重复打开会唤起已有窗口。
- 在线片库、封面和示例视频按需加载，依赖网络。解码使用 `gstreamer1.0-libav` 与 `gstreamer1.0-plugins-bad` 等系统软件包。画中画仅在内核支持时显示。

## 开发与发行

在项目根目录执行 `bash packaging/linux/build.sh`。默认输出为 `release/linux/ubuntu-24.04/amd64/2.4.1-1/`。可使用 `QINGJU_VERSION=2.4.1-1` 指定包版本，使用 `QINGJU_OUT` 指定独立输出位置。构建需要项目的 Node 依赖、Go、dpkg-deb 和 desktop-file-utils。前端输出使用临时目录，不会覆盖 Web 端的构建目录。使用 `(cd desktop && go test ./cmd/qingju)` 验证服务路由。

本次仅发布完整安装包，手动升级。独立构建时生成的 `.sha256` 仅用于本地校验。
