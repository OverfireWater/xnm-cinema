import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
const base = process.env.APP_URL || "http://127.0.0.1:5173";
async function visit() {
  const p = await browser.newPage();
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => console.error(e.message));
  await p.goto(base);
  return p;
}
async function playing(p) {
  await p.waitForFunction(
    () => document.querySelector("video")?.currentTime > 0.3,
    null,
    { timeout: 45000 },
  );
}
async function watch(name) {
  const p = await visit();
  try {
    await p.getByRole("searchbox").fill(name);
    await p.getByRole("button", { name: "播放 " + name, exact: true }).click();
    await playing(p);
    console.log(
      "PASS",
      name,
      await p.locator("video").evaluate((v) => [v.currentTime, v.duration]),
    );
  } catch (e) {
    console.error(name, e.message);
    process.exitCode = 1;
  } finally {
    await p.close();
  }
}
async function cache() {
  const p = await visit();
  const click = (name) => p.getByRole("button", { name }).first().click();
  await p.getByRole("searchbox").fill("辛特尔");
  await click("播放 辛特尔");
  await playing(p);
  await click("离线缓存");
  await p.getByText("已缓存", { exact: true }).waitFor();
  await click("关闭");
  await p.reload();
  await p.getByRole("menuitem", { name: "我的" }).click();
  await click("我的下载");
  await p.context().setOffline(true);
  await click("离线播放");
  await playing(p);
  assert.match(await p.locator("video").evaluate((v) => v.src), /^blob:/);
  console.log("PASS persisted offline playback");
  await p.close();
}
try {
  await Promise.all([
    watch("地道战"),
    watch("DW English"),
    watch("Al Jazeera Arabic"),
    watch("从轨道看地球 2013"),
    cache(),
  ]);
} finally {
  await browser.close();
}
