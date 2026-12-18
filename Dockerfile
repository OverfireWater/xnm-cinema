# 小柠檬放映室：静态 React 前端 + nginx 反向代理 + 透明上游转发器
# React 负责全部加解密；nginx 只做静态托管和 proxy_pass；
# relay.mjs 只解决生产服务器到主接口机房 IP 不可达的问题，不做加解密。
FROM nginx:1.27-alpine

RUN apk add --no-cache nodejs
RUN rm -f /etc/nginx/conf.d/default.conf

COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY app/dist/ /usr/share/nginx/html/
COPY deploy/relay.mjs /app/relay.mjs
COPY deploy/docker-entrypoint.sh /docker-entrypoint-relay.sh
RUN chmod +x /docker-entrypoint-relay.sh

EXPOSE 80
ENTRYPOINT ["/docker-entrypoint-relay.sh"]
