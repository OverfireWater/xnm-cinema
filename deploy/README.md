# 部署说明（Docker + nginx）

## 架构

- 浏览器/React：负责主接口 AES 加解密、`secret_parse_api_url` → `parse_api` 解析、m3u8 重写
- 容器内 nginx：只做静态托管和 `/api/` 的 `proxy_pass`（不做加解密）
- 容器内 `relay.mjs`：透明转发层，只处理上游连通性与重试（主接口/解析接口/流媒体/封面图），不接触密钥
- `/api/img?url=`：原版封面多为 http 资源，HTTPS 页面直连会被拦截，统一走同源图片代理
- 容器只监听本机 `127.0.0.1:18090`，由宿主机 nginx 做 HTTPS 终止与域名转发

之所以保留一个极小的 relay：生产服务器到主接口原机房 IP 的直连会超时，而备用节点
`f2f1ae5.appjx001.com` 可达且 DNS 会轮换；relay 负责选可用 IP 并跟随 CDN 重定向。
加解密和 m3u8 重写已经全部在 React 中，不再需要 Python 运行时。

## 客户端

- APK：WebView 直接加载 `https://xnm.gzykzy.top/`，搜索、详情、加密线路解析与网页一致；主文档加载失败时回退内置静态资源。
- EXE：内嵌网页资源由 `127.0.0.1:38157` 提供，`/api/` 通过 Go 反向代理转到线上站点，避免 CORS 与混合内容问题。

## 构建

```bash
cd app && npm run build && cd ..
docker build -t xnm-cinema:latest -f Dockerfile .
```

## 上传并启动（服务器）

```bash
docker save xnm-cinema:latest | gzip > /tmp/xnm-cinema.tar.gz
scp /tmp/xnm-cinema.tar.gz gzykzy.top:/tmp/xnm-cinema.tar.gz
ssh gzykzy.top 'docker load -i /tmp/xnm-cinema.tar.gz && docker rm -f xnm-cinema; docker run -d --name xnm-cinema --restart unless-stopped -p 127.0.0.1:18090:80 xnm-cinema:latest'
```

服务器上的 `docker-compose.yml` 等价运行方式：

```yaml
services:
  xnm-cinema:
    image: xnm-cinema:latest
    container_name: xnm-cinema
    restart: unless-stopped
    ports:
      - "127.0.0.1:18090:80"
```

## 宿主机 nginx（宝塔）

配置文件见 `deploy/host-nginx/xnm.gzykzy.top.conf`，部署路径：

```text
/www/server/panel/vhost/nginx/xnm.gzykzy.top.conf
```

证书使用已有的泛域名证书：

```text
/www/server/panel/vhost/cert/wildcard.gzykzy.top/fullchain.pem
/www/server/panel/vhost/cert/wildcard.gzykzy.top/privkey.pem
```

该站点配置：

- 80 端口 301 跳转 HTTPS
- 443 端口反代到 `http://127.0.0.1:18090`
- 透传 `Host` 和 `X-Forwarded-Proto`，保证容器内重定向地址正确

生效：

```bash
/www/server/nginx/sbin/nginx -t && /www/server/nginx/sbin/nginx -s reload
```

## 访问

- 公网：<https://xnm.gzykzy.top/>
- 备案号：蜀ICP备2023033701号（已写入 React 页脚）

## 验收

- 首页/搜索：实时搜索「仙逆」返回原版结果
- 专线① BBA：MP4 直链可播
- 专线③ co：HLS，经容器代理 + 浏览器 m3u8 重写可播
- 花絮① co_egg：HLS 可播
- 独家① YKTX：HLS 可播
- 云播① / 备用①：原有明文 HLS 可播
- 专线② NBY：解析成功但源站分段目前返回占位图，原版 App 也显示「视频加载失败」，属于源站侧问题
