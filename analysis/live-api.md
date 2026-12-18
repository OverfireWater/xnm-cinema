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

## 前端实时计算 + Docker 部署（2026-12）

加解密与解析链路已整体搬到 React：

- `app/src/xnmCrypto.js`：Web Crypto AES-128-CBC、长度表切分、`secret_parse_api_url` 多轮候选、`parse_api` 校验重试、m3u8 重写（blob URL + 绝对代理 URI）
- `app/xnm_proxy.mjs`：Vite 开发环境的同源透传代理
- `deploy/relay.mjs`：生产容器内的透明转发层，只做上游可达性重试，不做解密
- `deploy/nginx/default.conf`：容器 nginx 只做静态托管 + `/api/` 的 `proxy_pass`
- `Dockerfile` / `docker-compose.yml`：单容器部署（nginx + Node 透明转发器）

生产服务器（`gzykzy.top`，宝塔）到原主接口机房 IP 直连会超时/重置；备用节点
`f2f1ae5.appjx001.com:12345` 可达并返回同样的加密信封，Host 头仍保持原主域名即可。
因此 relay 探测备用节点 IP，并在登录/详情/解析/流媒体请求中处理重定向和重试。

线上地址：`https://xnm.gzykzy.top/`（容器 `127.0.0.1:18090`，宿主机 nginx TLS 反代）。

备案号（取自 `www.gzykzy.top` 页脚）：`蜀ICP备2023033701号`，已写入 React 页脚。

公网验收：搜索「仙逆」、专线① BBA、专线③ co、花絮① co_egg、独家① YKTX、云播①、备用①
均可播放；专线② NBY 源站分段仍为占位图（原版 App 同样失败）。


## 信封解析修正（2026-12）

线上备用节点返回的详情响应会出现「长度表 A 被截断成很短前缀」的情况（例如只有 17 个字符），
因此不能取最长合法 A 前缀，而要按 Python 客户端的做法：从 4 开始逐字符推进切点，
满足「A 是 `0x..` 长度表 + 去掉 12 字节头后密文长度为 16 的倍数 + 整段解密后含 vod/page/total」
的第一个位置即为正确边界。另外服务端会丢掉 A 段自身的 `=` 填充，拼接后 `=` 出现在字符串中间，
前端 base64 解码需先忽略非字母表字符再补填充，否则 `atob` 会直接抛错。
WebCrypto 的 AES-CBC 会校验 PKCS7 填充，探测切点时必须整段解密，不能只解前几块。


## 评论接口（2026-12）

| method | data | 说明 |
|---|---|---|
| `comment_list` | `{vid, pg, token:""}` | 评论列表，每页 20 条 |

响应是完整 JSON（不是 vod/page 结构）：`{code:1, msg:"评论列表", page, pagecount, total, limit:20, data:[...]}`。
每条评论字段：`comment_id / comment_pid(0 为顶层) / comment_name / user_name(脱敏) / user_portrait / comment_time("MM-DD") /
comment_content / comment_up / comment_down / comment_report / reply_count / reply_list[]`，`reply_list` 最多内嵌 2 条，元素含
`comment_id / comment_pid / comment_name / comment_content`。

注意：参数名是 `vid`，传 `id` 会返回 `{"code":2,"msg":"参数验证失败"}`。写入类接口（`comment_add` 等）需要登录 token，
未登录调用无副作用；`comment_up` / `comment_report` 等方法名在当前服务端不存在（`method not found`）。

前端 `xnmCrypto.js`：`splitEnvelope` 探测条件增加 `"code"` 关键字以识别评论信封，`callJson()` 直接解析 JSON 明文。
本地发布的评论保存在 `localStorage`（`xnm.v1.comments.<vid>`），点赞状态保存在 `xnm.v1.commentLikes`。

## 分类接口（2026-12）

`video_list` 的 tid：20 电视剧 / 21 电影 / 22 综艺 / 23 动漫 / 24 儿童 / 26 短剧 / 28 直播。
首页七个货架即按此 tid 拉取（各取前 6），分类页支持分页与 `order`（最新/最热/好评）。
