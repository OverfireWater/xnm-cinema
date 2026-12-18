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
