import { defineConfig } from "vite";

// 开发服务默认把 /api/ 代理到线上生产站点，保证本地页面也能展示真实片库数据。
// 需要指向本地或自建中转时，设置 XNM_API_TARGET。
const apiTarget = process.env.XNM_API_TARGET || "https://xnm.gzykzy.top";

export default defineConfig({
  server: {
    proxy: {
      "/api/": {
        target: apiTarget,
        changeOrigin: true,
        secure: true,
      },
    },
  },
});
