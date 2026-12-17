import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: "chrome" });
const p = await b.newPage();
p.setDefaultTimeout(12000);
p.on("pageerror", (e) => console.log("PAGEERR", e.message));
const url = process.env.APP_URL || "http://192.168.1.14:5173";
await p.goto(url);
await p.getByRole("searchbox").fill("仙逆");
await p.getByRole("button", { name: "播放 仙逆", exact: true }).waitFor();
console.log("results", await p.locator('button[aria-label^="播放 "]').count());
await p.getByRole("button", { name: "播放 仙逆", exact: true }).click();
await p
  .getByText("第 1 集")
  .first()
  .waitFor()
  .catch(() => {});
await p.waitForFunction(
  () => document.querySelector("video")?.currentTime > 0.3,
  null,
  { timeout: 45000 },
);
console.log(
  "PLAYING",
  await p
    .locator("video")
    .evaluate((v) => [v.currentTime, v.duration, v.readyState]),
);
await p.screenshot({ path: "../analysis/xianni-play.png" });
await b.close();
console.log("PASS xianni search and HLS playback");
