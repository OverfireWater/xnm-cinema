import { chromium } from "playwright-core";
const b = await chromium.launch({ channel: "chrome" });
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
p.setDefaultTimeout(15000);
p.on("pageerror", (e) => console.log("ERR", e.message));
await p.goto(process.env.APP_URL || "http://192.168.1.14:5173");
await p.getByRole("searchbox").fill("仙逆");
await p.getByRole("button", { name: "播放 仙逆", exact: true }).click();
await p.waitForFunction(
  () => document.querySelector("video")?.currentTime > 0.3,
  null,
  { timeout: 45000 },
);
await p.getByRole("button", { name: "第50集", exact: true }).click();
await p.waitForFunction(
  () => document.querySelector("video")?.currentTime > 0.3,
  null,
  { timeout: 45000 },
);
console.log(
  "EP50",
  await p.locator("video").evaluate((v) => [v.currentTime, v.duration]),
);
await p.screenshot({ path: "../analysis/xianni-ep50.png" });
await b.close();
