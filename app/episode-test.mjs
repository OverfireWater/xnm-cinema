// 本地 Vite + Chrome。替换片库数据与解析服务，实际挂载 App、播放器并解码自带视频。
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = process.env.BASE || "http://127.0.0.1:5173/";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const api = `
export const videoList = async () => ({ data: [{ vod_id: 1, vod_name: '本地测试' }] });
export const searchPage = videoList;
export const commentList = videoList;
export const videoDetail = async () => ({ vod_info: { vod_name: '本地换源验证' } });
export const toLines = () => window.lines;
export async function resolvePlayUrl({token}) {
  window.attempts.push(token);
  if (token.startsWith('fail')) throw Error('解析失败');
  if (token === 'slow') await new Promise(resolve => window.release = resolve);
  return {url: location.origin + '/media/sintel.mp4?episode=' + token};
}`;
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(10000);
const broken = [];
const media = (token) => new URL(`media/sintel.mp4?episode=${token}`, base).href;
const bad = (token) => new URL(`bad/${token}.mp4`, base).href;
const line = (...urls) => ({ episodes: urls.map((url, i) => ({ name: `第${i + 1}集`, url })) });
async function load(lines) {
  broken.length = 0;
  await page.goto(base + "?tab=me");
  await page.locator(".profile-name").waitFor();
  await page.evaluate((lines) => {
    window.lines = lines;
    window.attempts = [];
    window.played = [];
    document.addEventListener("playing", (e) => window.played.push(e.target.currentSrc), true);
    history.pushState({}, "", "?id=1");
    dispatchEvent(new PopStateEvent("popstate"));
  }, lines);
  await page.locator(".detail-title").waitFor();
}
const pick = (n) => page.locator(`.pc-ep-grid [title="第${n}集"]`).click();
const playing = (token) =>
  page.waitForFunction((expected) => {
    const v = document.querySelector(".xp video");
    return v && v.currentSrc === expected && v.currentTime > 0.15 && !v.paused;
  }, media(token));
const selected = () => page.locator(".pc-line.on span").innerText();
const ep = () => page.locator(".pc-ep-grid .ep.on").innerText();
const toast = page.locator(".ant-message-notice").filter({ hasText: "当前线路不可用" });
const attempts = () => page.evaluate(() => window.attempts);
try {
  // 每个场景使用同一个影片 ID，隔离续播进度，保留要验证的排序偏好。
  await page.addInitScript(() => localStorage.removeItem("xnm.v1.history"));
  await page.route(/\/src\/xnmCrypto\.js(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: "application/javascript", body: api }),
  );
  await page.route("**/bad/*.mp4", (route) => {
    broken.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 404, body: "" });
  });
  // 同线路多个地址先于跨线路尝试。
  const multi = line(media("1"), bad("a"));
  multi.episodes[1].sources = [{ url: bad("a") }, { url: media("within") }];
  await load({ 主线: multi, 备用: line(media("other"), "unused") });
  await pick(2);
  await playing("within");
  assert.deepEqual(broken, ["/bad/a.mp4"]);
  assert.deepEqual(await attempts(), []);
  assert.equal(await selected(), "主线");
  assert.equal(await toast.count(), 0);
  console.log("PASS 同线路先耗尽地址，成功时不跨线路");

  const shifted = line(media("first"), "fail-shifted");
  shifted.episodes[1].name = "第3集";
  const shortage = line("fail-missing");
  await load({
    主线: line("a1", bad("main")),
    缺集: shortage,
    错位: shifted,
    解析失败: line("b1", "fail-parse"),
    媒体失败: line("c1", bad("second")),
    可用: line("d1", "slow"),
  });
  await pick(2);
  await page.waitForFunction(() => !!window.release);
  assert.equal(await toast.count(), 0);
  assert.equal(await page.locator(".xp-fail").count(), 0);
  assert.deepEqual(broken, ["/bad/main.mp4", "/bad/second.mp4"]);
  assert.deepEqual(await attempts(), ["fail-parse", "slow"]);
  console.log("PASS 跳过缺集与编号错位，解析和媒体失败均继续，每条线路只尝试一次");
  let allow;
  const gate = new Promise((resolve) => {
    allow = resolve;
  });
  await page.route("**/sintel.mp4?episode=slow", async (route) => {
    await gate;
    await route.continue();
  });
  const request = page.waitForRequest("**/sintel.mp4?episode=slow");
  await page.evaluate(() => window.release());
  await request;
  assert.equal(await toast.count(), 0);
  allow();
  await playing("slow");
  assert.equal(await selected(), "可用");
  assert.equal(await ep(), "第2集");
  assert.equal(await toast.innerText(), "当前线路不可用，已切换到「可用」");
  await page.locator(".xp video").evaluate((v) => {
    v.currentTime = 12;
  });
  await page.waitForFunction(() => document.querySelector("video").currentTime > 12.3);
  await page.screenshot({ path: "/tmp/qj243-auto-line.png" });
  await page.locator(".xp video").evaluate(async (video) => {
    video.pause();
    await video.play();
  });
  assert.equal(await toast.count(), 1);
  console.log("PASS 真正 playing 后只提示一次，同集继续播放并高亮");

  await load({ 主线: line("a1", "fail-a"), 备用: line("b1", bad("all")), 最后: line("c1", "fail-c") });
  await pick(2);
  await page.locator(".xp-fail").waitFor();
  assert.deepEqual(await attempts(), ["fail-a", "fail-c"]);
  assert.deepEqual(broken, ["/bad/all.mp4"]);
  assert.equal(await toast.count(), 0);
  console.log("PASS 线路耗尽才显示失败面板且没有换源成功提示");
  await page.locator(".xp-fail").getByText("换源").click();
  await page.locator(".xp-cell", { hasText: "主线" }).click();
  await page.waitForFunction(() => attempts.length === 4);
  await page.locator(".xp-fail").waitFor();
  assert.deepEqual(await attempts(), ["fail-a", "fail-c", "fail-a", "fail-c"]);
  console.log("PASS 失败面板可手动换源并重置尝试链");
  await load({ 主线: line("fail-1"), 备用: line("fail-2") });
  await pick(1);
  await page.locator(".xp-fail").waitFor();
  assert.deepEqual(await attempts(), ["fail-1", "fail-2"]);
  await page.evaluate(() => (window.lines.主线.episodes[0].url = "retry"));
  await page.locator(".xp-fail").getByText("重试").click();
  await playing("retry");
  console.log("PASS 全部解析失败仍可重试成功");

  await load({ 主线: line("slow", media("new")), 备用: line("alt1", "alt2") });
  await pick(1);
  await page.waitForFunction(() => !!window.release);
  await pick(2);
  await playing("new");
  await page.evaluate(() => window.release());
  await page.waitForFunction(() => document.querySelector("video").currentTime > 0.5);
  assert.equal(await ep(), "第2集");
  assert.deepEqual(await page.evaluate(() => played), [media("new")]);
  console.log("PASS 换集后旧解析不能覆盖当前播放");
  await page.locator(".pc-line").getByText("备用").click();
  await playing("alt2");
  assert.equal(await ep(), "第2集");
  assert.equal(await toast.count(), 0);
  console.log("PASS 手动换源保留实际集号，手动成功不发自动换源提示");

  await load({ 主线: line("a1", media("live")), 缺集: line("missing"), 备用: line("b1", "resume") });
  await pick(2);
  await playing("live");
  await page.locator(".pc-line").getByText("缺集").click();
  await page.getByText("该线路没有这一集").waitFor();
  assert.equal(await selected(), "主线");
  assert.equal(await ep(), "第2集");
  assert.deepEqual(await attempts(), []);
  console.log("PASS 手动选择缺集线路不会跳到末集");
  await page.locator(".xp video").evaluate((v) => {
    v.currentTime = 8;
  });
  await page.waitForFunction(() => document.querySelector("video").currentTime > 8.3);
  await page.locator(".xp video").evaluate((v) => v.dispatchEvent(new Event("error")));
  await playing("resume");
  await toast.waitFor();
  assert(await page.locator(".xp video").evaluate((v) => v.currentTime >= 8));
  assert.equal(await ep(), "第2集");
  assert.equal(await selected(), "备用");
  console.log("PASS 播放途中发生媒体错误，同集换源后保留进度");

  await load({ 主线: line("slow", media("new")), 备用: line("alt1", "alt2") });
  await pick(2);
  await playing("new");
  await pick(1);
  await page.waitForFunction(() => !!window.release);
  await page.locator(".xp").hover();
  await page.locator(".xp").getByRole("button", { name: "返回", exact: true }).click();
  await page.locator(".xp").waitFor({ state: "detached" });
  await page.evaluate(() => window.release());
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.equal(await page.locator(".xp, .detail-resolving").count(), 0);
  console.log("PASS 关闭播放器后迟到的解析结果不会重新打开视频");

  const series = Array.from({ length: 103 }, (_, i) => media(i + 1));
  await load({ 高清: line(...series), 备用: line(...series.map((_, i) => "alt" + (i + 1))) });
  const pcOrder = page.locator(".pc-tabs .ep-order");
  await pcOrder.getByText("倒序").click();
  assert.equal(await page.locator(".pc-ep-grid .ep").first().innerText(), "第103集");
  await page.getByText("下一页", { exact: true }).click();
  assert.equal(await page.locator(".pc-ep-grid .ep").first().innerText(), "第53集");
  await pick(52);
  await playing(52);
  assert.equal(await ep(), "第52集");
  assert.equal(await page.locator(".pc-pager span").innerText(), "2 / 3");
  await page.locator(".xp video").evaluate((v) => {
    v.currentTime = 12;
  });
  await page.waitForFunction(() => document.querySelector("video").currentTime > 12.3);
  await page.screenshot({ path: "/tmp/qj243-pc-order.png" });
  console.log("PASS 倒序分页后点击正确原始集号并留在当前页");
  const player = page.locator(".xp");
  await player.hover();
  await player.getByText("倍速", { exact: true }).click();
  await player.getByText("1.5x", { exact: true }).click();
  await player.getByRole("button", { name: "全屏", exact: true }).click();
  await page.waitForFunction(() => !!document.fullscreenElement);
  await player.getByRole("button", { name: "下一集" }).click();
  await playing(53);
  assert(
    await player.evaluate(
      (el) => document.fullscreenElement === el && el.querySelector("video").playbackRate === 1.5,
    ),
  );
  await player.getByRole("button", { name: "退出全屏" }).click();
  await page.waitForFunction(() => !document.fullscreenElement);
  console.log("PASS 切换剧集保持全屏和倍速");
  assert.equal(await ep(), "第53集");
  await player.hover();
  await player.getByRole("button", { name: "下一集" }).click();
  await playing(54);
  assert.equal(await ep(), "第54集");
  assert.equal(await page.locator(".pc-pager span").innerText(), "1 / 3");
  console.log("PASS 播放器连续换集按原序，页码和高亮跨页跟随");
  await player.hover();
  await player.getByRole("button", { name: "选集" }).click();
  assert.equal(await player.locator(".xp-cell").first().innerText(), "第103集");
  assert.equal(await player.locator(".xp-cell.on").innerText(), "第54集");
  await player.locator(".xp-cell").first().click();
  await playing(103);
  assert.equal(await ep(), "第103集");
  console.log("PASS 播放器选集面板同步顺序与高亮");

  await page.setViewportSize({ width: 320, height: 740 });
  await load({ 高清: line(...series), 备用: line(...series.map((_, i) => "alt" + (i + 1))) });
  assert.equal(await page.locator(".ep-row .ep").first().innerText(), "第103集");
  await page.locator(".eps-title").click();
  const sheet = page.locator(".xnm-sheet.open");
  assert.equal(await sheet.getByText("倒序").getAttribute("aria-pressed"), "true");
  assert(await sheet.locator(".xnm-sheet-head").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await sheet.locator(".ep").nth(1).click();
  await playing(102);
  assert.equal(await page.locator(".ep-row .ep.on").innerText(), "第102集");
  console.log("PASS 重载后移动窄屏顺序持久化，预览与面板高亮一致");
  await page.locator(".detail-action", { hasText: "换源" }).click();
  await sheet.getByText("备用", { exact: true }).click();
  await playing("alt102");
  assert.equal(await page.locator(".ep-row .ep.on").innerText(), "第102集");
  assert.deepEqual(errors, []);
  console.log("PASS 移动手动换源保留实际集号，全程无脚本错误");
} finally {
  await browser.close();
}
