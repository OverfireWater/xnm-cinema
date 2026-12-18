# 小柠檬原版接口还原记录

## 请求
- 端点：`POST http://b6cd3b470.xnm102.com:12345/nxnm.php/v7/logs`
- 体：`base64url(IV(16) + AES-128-CBC/PKCS7(JSON))`，JSON 为 `{"method":..,"data":{..},"csrf":毫秒时间戳}`
- 密钥：`ec4a942193a76dbdeb25362c9bb6a1f4`（16 字节）
- 头必须齐全，缺 `platform-version` / `build-time` 会退化成 17 字节错误壳：
  `user-agent: Dart/3.13 (dart:io)`、`version: 2.2.1`、`version-number: 121`、
  `pk-id: com.jinrisyxj.measure.xnme`、`build-time: 1792425247488`、`platform: android`、
  `platform-version: <真实 Build 串>`、`content-type: text/plain`、`accept-encoding: gzip`

## 响应
- 信封：`base64(长度表) + base64(B) + 24 字符尾`
- `B = 12 字节服务端头 + AES-128-CBC(IV 全零) 密文`
- 长度表 base64 填充可能缺省 → 按「B 满足 `(len-12)%16==0` 且明文含 `vod`/`page`」反推切点
- 首块明文被零 IV 覆盖 → 从 `"data":[` 起解析，`page`/`pagecount` 由残余文本回填

## 方法
| method | data | 说明 |
|---|---|---|
| `search` | `{pg,text,token}` | 按片名搜索 |
| `video_list` | `{pg,tid,class,area,lang,year,order,token}` | 分类列表 |
| `video_detail` | `{id,sign_md5,apk_path,apk_length,token}` | 详情，缺签名会返回「破解版本」拦截 |

`sign_md5` = APK 中 `META-INF/CERT.RSA` 的 MD5 = `1dda11e52ac41872c38e906c12f8d67c`。

## 线路
`vod_url_with_player` 返回 7 条线路，`parse_secret=true` 的地址是自定义密文，
需经 `parse_api`（`/btjson`、`/xmy`、`/kafei`、`/qcb`）二次解析；`云播①`/`备用①` 是明文 m3u8 可直接播。

## 实测
- 搜索：庆余年 22 / 狂飙 140 / 三体 30 / 鬼灭之刃 50 / 老友记 70 / 千与千寻 7
- 播放：仙逆第 1、2、50 集实测可播（`v.cdnlz14.com`、`vip.ffzy-plays.com`）

## 加密线路解析（已打通）

主接口 `secret_parse_api_url` 的 data 为 `{url: 原始令牌, player_code: 线路代号, token: ""}`。
响应明文中的 `"data":"<长 base64>"` 就是 `parse_api` 的 `url` 参数；随后 GET `parse_api + urlencode(data)`，
返回 JSON 的 `url` 即最终播放地址。`隐藏`首块被错误 IV 覆盖，`data` 字段可能被截断，处理方式是：
枚举长度表切点，按可变头部 `len(B)%16` 解出明文候选，优先取 `"data":"..."` 的完整值，逐个用 `parse_api` 验证，失败重试主接口（最多 20 次）。
`parse_secret=false` 的线路（独家①）直接把原始令牌传给 `parse_api`。

对应关系：
| 线路 | code | secret | parse_api | 结果 |
|---|---|---|---|---|
| 专线① | BBA | true | `/btjson?url=` | MP4 直链，已播放 |
| 专线② | NBY | true | `/xmy?url=` | 解析出 m3u8，但源站分段目前返回占位图（原版 App 也报“视频加载失败”） |
| 专线③ | co | true | `/kafei?url=` | m3u8，经本地同源代理播放成功 |
| 花絮① | co_egg | true | `/kafei?url=` | m3u8，经本地同源代理播放成功 |
| 独家① | YKTX | false | `jx.alibabacloud.vip/jx?url=` | m3u8，经本地同源代理播放成功 |

浏览器直连这些 m3u8 域名会被 CORS 拦截，因此 Node 代理（`app/search_api.mjs`）新增：
- `GET /api/segment?url=<encoded>`：转发 TS/密钥并补 CORS
- `GET /api/stream.m3u8?url=<encoded>`：抓取并重写 m3u8 内的相对/绝对 URI 为代理地址
- `GET /api/resolve?token=&code=&api=&secret=`：调用 Python `resolve_play_url`；m3u8 结果自动包装为 `/api/stream.m3u8?...`
- 前端播放器遇到空 URL 的原版线路/选集时调用 `/api/resolve`，解析后重挂播放器；自动连播同样按需解析。
- 解析结果缓存 30 秒（签名地址可能很快过期）。
