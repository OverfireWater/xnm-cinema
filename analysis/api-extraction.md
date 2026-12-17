# 小柠檬原版接口提取报告

样本：`samples/original.apk`（`com.jinrisyxj.measure.xnme`，Flutter AOT，arm）。测试环境：隔离 Android 模拟器，应用流量经本地透明代理记录，并配合 Dart 堆内存提取。

## 已确认接口

| 接口 | 方法 | 用途 | 备注 |
|---|---|---|---|
| `http://b6cd3b470.xnm102.com:12345/nxnm.php/v7/actuator_info` | GET | 服务探测 | 200 空响应，用于多主机测活 |
| `http://b6cd3b470.xnm102.com:12345/nxnm.php/v7/logs` | POST | 业务数据 RPC（加密） | 观测到首页/分类加载触发该接口，业务数据经解密后为视频列表 JSON；搜索/详情使用同一加密通道（据内存字段推断） |
| `http://f13262810.xnm101.com:12345/nxnm.php/v7/...` | GET/POST | 备用主机 | 与主域名同路径 |
| `http://23.225.6.122:12345/nxnm.php/v7/...` | GET/POST | 备用主机 | 与主域名同路径 |
| `http://b379b620a.appjx002.com:12345/xmy?url=` | GET | 播放地址解析 | 备用：`f2f1ae5.appjx001.com:12345`、`178.98.33.194:12345`；需 iPhone UA |
| `http://b379b620a.appjx002.com:12345/btjson?url=` | GET | 播放地址解析（JSON） | 同上 |

业务 RPC 请求头（原版 `v2.2.1 / 121`）：

```
User-Agent: Dart/3.13 (dart:io)
version: 2.2.1
version-number: 121
pk-id: com.jinrisyxj.measure.xnme
build-time: 1792425247488
platform: android
platform-version: <Android 版本串>
Content-Type: text/plain
```

## 加密封装

- 请求体：URL-safe Base64（无填充），解码后为 16 字节整数倍（观测到 80/96/160 字节），符合 16 字节分组密码 + PKCS 填充特征。
- 响应体：`Content-Encoding: gzip`，正文为
  `Base64url("0x2360x169…") + Base64url(密文) + Base64url("xddappsecretkeyNNN")`。
  第一段是分块长度表；尾部是随响应变化的 `xddappsecretkey` + 三位编号（样本 124/244/140/280）。
- 使用响应尾部的 key 及 `appsecretkey` 变体测试过 AES-CBC/ECB/CTR/CFB/OFB、GCM、DES/3DES、Blowfish、RC4、ChaCha20、SM4 等常见组合，尚未还原出可读明文。说明还有未恢复的密钥派生/分块处理，或使用了自定义分组方案（Dart 内存中可见 PointyCastle 的 RSA/ChaCha20/EAX 算法注册表）。
- 已保存的样本：`analysis/capture/flows.jsonl`（请求/响应头、密文与尾部 key）。

## 已恢复的业务数据

在 App 打开《仙逆》详情后提取的 Dart 堆内存中，确认业务 JSON 被解析为 Dart 对象，字段包括：
`vod_id`、`vod_name`、`vod_pic`、`type_id`、`vod_remarks`、`vod_play_from`、`vod_play_server`、`vod_play_note`、`vod_play_url`、`vod_actor`、`vod_director`、`vod_year`、`vod_area`、`vod_lang`、`vod_content`。

播放源字段原值：`ffm3u8$$$NBY$$$lzm3u8$$$YKTX$$$BBA$$$co$$$co_egg`。

从内存重建了《仙逆》(2023) 两个源各 171 集（`app/src/xianni.json`）：

- 线路1（lzm3u8）：`v.cdnlz14.com / v.cdnlz21.com / v.lzv22.com / v.lzcdn27.com / v.lzcdn31.com / v.lzv40.com` 等 CDN，171 集无缺集。
- 线路2（ffm3u8）：`vip.ffzy-plays.com / setup.ffzy-ting.com / super.ffzy-online6.com / vod.ffzy-plays50.com`，171 集无缺集。
- 抽测第 1/2/50/100/139/150/171 集两线路均返回 200/206，HLS 主清单有效；网页播放器实测第 1、50 集播放成功。
- 提取脚本：`catalog/extract_xianni.py`（输入 `tools/memdump/dump.bin`）。

## 未完成项与后续

1. 业务 RPC `/logs` 的请求加密与响应解密尚未还原，因此首页、分类、搜索等动态接口还没有接到 React 客户端；当前《仙逆》数据是从原版运行内存提取后随包分发，不会跟随服务端更新。
2. 下一步：在 Dart AOT 中定位加解密函数/密钥派生（或 hook 解密入口拿到明文与密钥），再接入 `/logs` RPC；这样可实时拉取搜索、分类、详情与播放源。
3. 播放地址可能随 CDN 轮换/过期，后续可接原版解析接口 `/xmy?url=` 刷新。
## 请求/响应结构补充（第二轮）

### 请求体

- 所有 `/logs` POST 请求体为 base64url 文本，解码后长度是 16 字节整数倍（观测：96/80/112/128/160/288/544）。
- 结合内存中保留的明文 `{"method":"video_detail","data":{"id":267857,"sign_md5":"1dda11e52ac41872c38e906c12f8d67c","apk_path":"/data/app/.../base.apk","apk_length":44084746,"token":""},"csrf":1797520461141}`（257 字节），与抓包中 384 字符请求体对应：257 + PKCS7 填充 15 = 272 字节密文，再前置 16 字节随机 IV = 288 字节。结论：请求加密大概率为 `AES/CBC/PKCS7`，正文格式为 `base64url(IV(16) + ciphertext)`。
- 请求 JSON 字段：`method`、`data`、`csrf`；`data` 含 `id`、`sign_md5`、`apk_path`、`apk_length`、`token`。
- `sign_md5` 已确认等于 APK 内 `META-INF/CERT.RSA` 的 MD5（`1dda11e52ac41872c38e906c12f8d67c`），即服务端用它识别原版签名。

### 响应体

- 响应仍是 `base64url(长度表) + base64url(密文) + base64url("xddappsecretkeyNNN")`；密文长度（4332/409 等）不是 16 字节整数倍，说明响应加密尚未确认为请求同一套 AES/CBC，可能为流密码、分组模式混合或自定义封装。

### 密钥恢复进展

- 已用已知明文（`{"method":"video_detail`）对 dump.bin、dump2.bin、libapp 运行时内存、启动阶段 Dart 堆做逐字节 16/24/32 字节 AES 密钥暴力扫描（含 IV 前置/后置两种布局，含 PKCS7 校验），无命中。
- 已穷举 `sign_md5`、APK 证书摘要、请求头字段、请求 JSON 字段、`xddappsecretkey+编号`、响应尾部编号等常见单/双/三段 MD5/SHA1/SHA256 派生，均无命中。
- 下一步方向：定位 Dart AOT 加密函数的密钥加载点；或用 gdbserver RSP 在请求加密瞬间抓取关键内存/AES 轮密钥。当前已保留脚本：`tools/brute_pad.c`、`tools/brute_key.c`、`tools/rsp_client.py`。
### 复刻现状（第二轮收尾）

- 原版 `/logs` 请求明文已知（例如 `video_detail`），其字段可作为实现搜索/详情的模板；`sign_md5` 即原版 APK 证书 MD5，字典字段名（`vod_id`/`vod_name`/`vod_pic`/`type_id`/`vod_remarks`/`vod_year`/`vod_area`/`vod_actor` 等）来自原版 Dart 堆，说明服务端返回标准苹果 CMS 风格数据。
- 请求加密为 AES/CBC/PKCS7 + 16 字节 IV 前置（base64url），但密钥尚未恢复；已排除：内存中任意 16/24/32 字节窗口、常见 MD5/SHA 派生、`xddappsecretkey` 编号、签名/APK/设备字段组合。
- 在原版中搜索「斗罗大陆」可得到 6 条结果（斗罗大陆II绝世唐门、斗罗大陆、斗罗大陆2：绝世唐门、斗罗大陆之燃魂战、斗罗大陆剧场版剑道尘心、斗罗大陆），说明原版接口稳定可用；本地复刻仍需密钥或对等数据通道。
- 已排除的替代通道：Flutter 语义树（`uiautomator` 只能拿到输入框）、Frida Gadget（在 ndk_translation 下不监听 TCP）、`gdbserver`（i686 版本不兼容 arm32 目标）、内存扫描器注入（原版启动后短时正常退出）。
