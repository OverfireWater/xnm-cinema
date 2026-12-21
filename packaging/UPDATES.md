# 桌面一键更新与发版验证

Windows x64、Ubuntu 24.04 amd64 支持应用内更新。用户可从左下角「版本更新」中检查、停止检查或关闭启动检查。默认在启动时联网，播放期间推迟新版本弹窗。点击「下载并安装」后可以在下载、校验阶段取消。安装阶段请勿关机。

单次检查的预算为 25 秒，界面另有 20 秒看门狗：超时会显示失败原因并恢复按钮，可直接重试；检查进行中再次点击会抢占旧请求，不会互相阻塞。上述预算与抢占行为由 `desktop/internal/desktopupdate` 与 `app/src/DesktopUpdate.jsx` 共同保证。

## 更新来源

客户端匿名读取 GitHub `OverfireWater/xnm-cinema` 和 Gitee `kz_y/xnm-cinema` 正式发行列表，过滤草稿、预发布和无签名的历史版本。按数字比较 `vX.Y.Z-adfree`，从该标签读取以下文件。下载优先使用 GitHub，网络中断或限流时可使用通过校验的镜像。两端同版元数据冲突或签名不匹配会阻止安装。

| 标签根目录 | 作用 |
| --- | --- |
| `version.txt` | 单行三段版本号 |
| `CHANGELOG.md` | 本次发行的中文更新说明 |
| `update.json` | 项目、通道、标签、版本及日志摘要、平台、架构、附件名、字节和 SHA-256 |
| `update.json.sig` | 清单原始字节的 Ed25519 签名，使用 Base64 编码 |

清单 `schema` 保持 `1`，各平台 artifact 可选带 `deltas`（`{from,file,size,sha256}`）。旧客户端忽略未知字段，仍按整包升级。

客户端内置发行公钥。已签名的清单同时约束包摘要和日志内容。项目签名与操作系统的发布者证书分别管理。网页只使用原有静态资源和业务接口，Android 不连接桌面更新源。

## 增量更新

已安装版本命中签名清单的 `deltas`、且补丁明显小于整包时，客户端优先下载补丁并用本机缓存的旧版安装包重建完整安装包，再用清单里的完整包 SHA-256 校验，通过后才安装。补丁缺失、下载中断、重建失败、摘要不符或磁盘不足都会自动回退整包下载，界面「更新方式」会显示实际使用的路径。

| 平台 | 增量基线来源 |
| --- | --- |
| Windows | 上次更新成功后缓存到用户缓存目录 `qingju/updates/base-<版本>/` 的安装包 |
| Ubuntu | 更新流程中已下载并校验的旧版恢复 DEB |

补丁格式 `QJDP1`：头部含格式版本、基线 SHA-256、目标 SHA-256 与目标字节数；指令流为「从基线拷贝」与「flate 压缩字面量插入」；同一输入产出相同字节。应用端先校验全部指令边界，再校验基线摘要、目标长度与 SHA-256，写临时文件后原子改名，失败不改动任何已有文件。生成与应用均为纯 Go，无第三方依赖。补丁名固定 `qingju_<from>_to_<to>_<arch>.qjpatch`，`from` 必须严格小于目标版本。

**压缩格式与补丁收益**：DEB 使用 xz 整体压缩，NSIS 使用 solid LZMA，两者都是连续流，任何改动都会让后续字节整体位移，因此跨版本补丁可能接近甚至大于整包。客户端只在补丁确实更小时启用增量（`Candidate.WorthDelta`），否则直接整包下载，不会多下载一次。发布前请用下面的命令实测补丁占比，低于约 60% 才值得上传。

```bash
cd desktop
go run ./cmd/release delta -base OLD安装包 -target NEW安装包 -out /tmp/patches
```

## 安装与恢复

- Windows 运行独立的 `Updater.exe` 副本。更新器核对当前进程和安装登记、备份受管文件、快捷方式与卸载项，确认接管后旧窗口退出。它在原路径执行静默安装，并在新界面就绪后完成事务。安装异常、提前退出或启动超时会触发恢复。意外断电后，应用下次启动会检查未完成的事务。WebView2 资料目录和本地来源保持不变。
- Ubuntu 先核验或下载已安装版本的 DEB 作为恢复包，再获取新版。通过 PackageKit 和系统图形授权安装，以原桌面用户重启。必要时再次申请授权恢复旧包。若取消恢复，可在弹窗里重试。缓存位置见 [Linux 说明](linux/README.md)。
- 两端等待新界面就绪的上限为 60 秒。该信号由本机界面发出，不依赖外部片库。恢复后重新检查版本需要用户再次确认安装。客户端不会循环自动安装。

## 后续发版

保留已发布的签名标签和相应安装包，特别是 Ubuntu 安装所需的历史恢复包。不要用新的二进制覆盖已签名版本。修改 `version.txt`、`CHANGELOG.md`、Android 清单的版本名称与递增的版本代码，并同步文档、下载链接及截图。普通构建者只需执行以下命令，无需签名私钥。

```bash
npm --prefix app ci
bash package-all.sh
python3 verify-release.py
```

带增量补丁的签名在 `sign` 上追加 `-patches` 目录（同时放入对应基线安装包），签名前会逐个真实应用补丁并比对目标大小与 SHA-256，坏补丁不会被签出。未传 `-patches` 时清单与旧版一致。

仅发行维护者在仓库外保管私钥，限制为本人可读写并加密离线备份。下列命令从项目根目录执行。设置 `QINGJU_SIGNING_KEY` 为现有发行私钥的绝对路径。使用受信任的构建环境，确保 `GOFLAGS` 未指定测试构建标签。

```bash
set -eu
version=$(tr -d '\r\n' < version.txt)
out="$PWD/release/v${version}-adfree"
work=$(mktemp -d)
cp "$out"/*.deb "$out"/*.exe "$work/"
(cd desktop && go build -buildvcs=false -o "$work/release" ./cmd/release)
"$work/release" sign -key "${QINGJU_SIGNING_KEY:?}" -source . -packages "$out" -out "$work"
for platform in windows linux; do
  "$work/release" verify -dir "$work" -platform "$platform"
done
cmp version.txt "$work/version.txt"
cmp CHANGELOG.md "$work/CHANGELOG.md"
install -m644 "$work/update.json" "$work/update.json.sig" .
sha256sum "$out"/*
```

检查源码和最终安装包一致，把四个元数据文件与对应源码提交到同一个发行提交。给该提交创建注释标签，推送到两个仓库并创建正式 Release。各上传三个已冻结安装包，正文列出三个 SHA-256。发布后用下文的匿名网络测试复验。`keygen` 仅供新项目或隔离测试生成密钥，日常升级不要更换密钥。更换发行公钥需要先通过旧密钥签发支持迁移的客户端。

## 回归命令

```bash
(cd desktop && go test -race -count=1 -tags qingju_testkey ./...)
(cd desktop && go vet ./... && GOOS=windows GOARCH=amd64 go vet ./...)
node app/update-test.mjs
node app/episode-test.mjs
# 启动 npm --prefix app run dev 后在另一终端运行
node app/pc-test.mjs
node app/public-test.mjs
node app/player-test.mjs
node app/caption-test.mjs
```

Windows 集成测试使用安装了 Wine64、xdotool、NSIS、ImageMagick 的独立 X11 环境。准备专用的空白 Wine 前缀，核对其桌面和开始菜单均位于该前缀内，并设置 `WEBVIEW2_BOOTSTRAPPER` 指向微软官方引导程序。在项目根目录执行以下命令。脚本使用临时签名密钥和原生测试进程代替 WebView2 就绪信号。

```bash
export QINGJU_TEST_PREFIX="${WINEPREFIX:?}"
python3 packaging/windows/installer-test.py release/v2.4.2-adfree/qingju_2.4.2_windows_x64_setup.exe
python3 packaging/windows/update-test.py
```

Ubuntu 的 `packaging/linux/test-root.sh OLD.deb NEW.deb` 在临时 dpkg 根目录执行升级和回退，需要隔离构建环境的 root 权限。Go 测试另用私有 D-Bus 测试 PackageKit 交互。完整实机验证还需原生 Windows WebView2 和 Ubuntu 图形授权会话。

在 2.4.2 标签对应的工作树中验证双仓匿名下载和同版本检测。`check` 返回 `null` 表示没有更高版本，失败会返回非零退出码。该命令不会执行安装。

```bash
cd desktop
QINGJU_LIVE=1 go test -count=1 -v -timeout 45m -run '^TestPublicMirrors$' ./internal/update
go run ./cmd/release check -current 2.4.2 -platform windows
go run ./cmd/release check -current 2.4.2-1 -platform linux
```
