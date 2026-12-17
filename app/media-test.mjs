import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
const b = await chromium.launch({ channel: "chrome" });
const url = process.env.APP_URL || "http://127.0.0.1:5173";
try {
  const p = await b.newPage();
  p.setDefaultTimeout(12000);
  await p.goto(url);
  const click = (name) => p.getByRole("button", { name }).first().click();
  await p.getByRole("searchbox").fill("辛特尔");
  await click("播放 辛特尔");
  const download = p.waitForEvent("download");
  await p.getByRole("link", { name: "下载" }).click();
  assert.equal(
    fs.statSync(await (await download).path()).size,
    fs.statSync("public/media/sintel.mp4").size,
  );
  await click("关闭");
  await click("添加");
  await p.locator("input[name=url]").fill(url + "/media/bunny.mp4");
  await p.getByText("保存地址").click();
  await click("播放 http");
  const other = p.waitForEvent("download");
  await p.getByRole("dialog").getByRole("button", { name: /下载$/ }).click();
  assert.equal(
    fs.statSync(await (await other).path()).size,
    fs.statSync("public/media/bunny.mp4").size,
  );
  console.log("PASS local and HTTP download");
  await click("关闭");
  await p.getByRole("menuitem", { name: "首页" }).click();
  await p.getByRole("searchbox").fill("钢铁之泪");
  await click("播放 钢铁之泪");
  await p.waitForFunction(
    () => document.querySelector("video")?.currentTime > 0.25,
    null,
    { timeout: 55000 },
  );
  console.log("PASS HLS");
} finally {
  await b.close();
}
