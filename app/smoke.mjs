import { chromium } from "playwright-core";
import assert from "node:assert/strict";

import { parseList } from "./src/library.js";
const url = process.env.APP_URL || "http://127.0.0.1:5173";
assert.throws(() => parseList("javascript:void(0)"));
assert.equal(
  parseList("#EXTM3U\n#EXTINF:-1,Demo\nhttps://example.org/show.mp4")[0].title,
  "Demo",
);
const b = await chromium.launch({ channel: "chrome" });
try {
  const p = await b.newPage();
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name) =>
    p
      .getByRole(
        ["首页", "我的", "排行榜"].includes(name) ? "menuitem" : "button",
        {
          name,
          exact: ![
            "首页",
            "我的",
            "排行榜",
            "添加",
            "立即播放",
            "我的收藏",
            "播放历史",
          ].includes(name),
        },
      )
      .first()
      .click();
  const running = () =>
    p.waitForFunction(
      () => document.querySelector("video")?.currentTime > 0.12,
    );
  await p.goto(url);
  await p.getByRole("button", { name: "用户使用手册" }).first().waitFor();
  await p.waitForLoadState("networkidle");
  await p.screenshot({ path: "../analysis/home.png", fullPage: false });
  const names = await p
    .locator('button[aria-label^="查看 "]')
    .evaluateAll((items) => items.slice(0, 3).map((i) => i.ariaLabel));
  assert.deepEqual(names, ["查看 云初令", "查看 此刻的生活", "查看 疾风劲草"]);
  await click("查看 此刻的生活");
  assert.match(
    await p.getByRole("link", { name: "前往腾讯视频" }).getAttribute("href"),
    /^https:\/\/v.qq.com/,
  );
  await click("关闭");
  await click("更多连续剧");
  assert.equal(await p.locator('button[aria-label^="查看 "]').count(), 30);
  await p.locator(".ant-pagination-next").click();
  assert.equal(await p.locator('button[aria-label^="查看 "]').count(), 30);
  await p.getByRole("tab", { name: "首页", exact: true }).click();
  await p.getByRole("searchbox").fill("辛特尔");
  await click("收藏");
  await click("播放 辛特尔");
  await running();
  await p.locator("video").evaluate((v) => {
    v.currentTime = 8;
  });
  await p.getByText("1 倍速", { exact: true }).click();
  await p.getByText("1.5 倍速", { exact: true }).last().click();
  assert.equal(await p.locator("video").evaluate((v) => v.playbackRate), 1.5);
  await click("关闭");
  await p.reload();
  await click("排行榜");
  await p.getByText("本机播放排行").waitFor();
  await p.getByText("总排行").click();
  await p.getByText(/播放 1 次/).waitFor();
  await click("我的");
  await click("我的收藏");
  await click("播放 辛特尔");
  await p.waitForFunction(
    () => document.querySelector("video")?.currentTime >= 7.9,
  );
  await p.keyboard.press("Escape");
  await click("播放历史");
  await click("移除");
  await click("首页");
  await p.getByRole("searchbox").fill("大雄兔");
  assert.equal(await p.locator("button[aria-label^='播放 ']").count(), 1);
  await click("添加");
  await p
    .locator('input[accept="video/*"]')
    .setInputFiles("public/media/sintel.mp4");
  await click("播放 sintel.mp4");
  await running();
  await click("关闭");
  await click("添加");
  await p.locator('input[accept=".json,.m3u"]').setInputFiles({
    name: "test.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify([
        {
          title: "分集测试",
          episodes: [
            { url: url + "/media/sintel.mp4" },
            { url: url + "/media/bunny.mp4" },
          ],
        },
      ]),
    ),
  });
  await click("播放 分集测试");
  await running();
  await click("第 2 集");
  await running();
  assert.match(await p.locator("video").getAttribute("src"), /bunny/);
  await click("关闭");
  await p.evaluate(() => localStorage.clear());
  await p.setViewportSize({ width: 390, height: 844 });
  await p.reload();
  await p.getByRole("button", { name: "用户使用手册" }).first().waitFor();
  await p.waitForLoadState("networkidle");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await p.screenshot({ path: "../analysis/mobile.png", fullPage: false });
  assert.deepEqual(errors, []);
  console.log(
    "PASS",
    url,
    "playback resume favorites history search file JSON M3U episodes mobile",
  );
} finally {
  await b.close();
}
