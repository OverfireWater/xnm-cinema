// 线上验收：备案号固定、搜索加载态、原版详情、默认线路播放、观看历史落库。
// 用法：node app/public-test.mjs   （BASE 可覆盖，默认线上地址）
import { chromium } from "playwright-core";

const base = process.env.BASE || "https://xnm.gzykzy.top/";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("502") && !m.text().includes("400"))
    errors.push(m.text().slice(0, 160));
});

let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " " + extra : ""}`);
  if (!ok) failed++;
};

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForTimeout(600);

const icp = await page.locator(".xnm-icp").innerText();
check("备案号固定页脚", icp.includes("蜀ICP备2023033701号"), icp);
const fixed = await page.locator(".xnm-icp").evaluate((el) => getComputedStyle(el).position);
check("备案号 position:fixed", fixed === "fixed", fixed);

await page.locator(".xnm-searchbtn").click();
await page.locator(".search-field input").fill("仙逆");
await page.waitForTimeout(450);
check("搜索加载态", (await page.locator(".skel-card").count()) > 0);

await page.waitForFunction(() => document.querySelectorAll(".listcard").length > 0, { timeout: 60000 });
const cards = await page.locator(".listcard").count();
check("原版搜索结果", cards > 0, `${cards} 条`);

await page.locator(".listcard").first().click();
await page.waitForFunction(() => document.querySelector(".detail-title"), { timeout: 60000 });
const detail = await page.locator("body").innerText();
check("详情页原版结构", ["选集", "作品信息", "演职人员", "换源"].every((k) => detail.includes(k)));
check("详情集数", (await page.locator(".ep").count()) > 0, `${await page.locator(".ep").count()} 集`);

await page.locator(".detail-play").click();
const started = Date.now();
await page.waitForFunction(
  () => {
    const v = document.querySelector("video");
    return v && !v.paused && v.currentTime > 0.4 && v.readyState >= 2;
  },
  { timeout: 120000 },
);
check("默认线路播放", true, `${Date.now() - started}ms`);
await page.waitForTimeout(2500);

const record = await page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem("xnm.v1.history") || "{}");
  return Object.values(h)[0] || null;
});
check("观看记录写入", !!record && record.time > 0, record ? `第${record.index + 1}集 ${record.time.toFixed(1)}s` : "");

await page.locator(".ant-modal-close").first().click().catch(() => {});
await page.waitForTimeout(400);
const back = page.locator(".detail-back");
if (await back.count()) await back.click();
await page.waitForTimeout(400);
const searchBack = page.locator(".xnm-iconbtn").first();
if (await searchBack.count()) await searchBack.click();
await page.waitForTimeout(400);
await page.locator(".xnm-tab", { hasText: "我的" }).click();
await page.waitForTimeout(400);
await page.locator(".profile-row").click();
await page.waitForTimeout(400);
check("观看历史列表", (await page.locator(".hist-row").count()) > 0);
const historyText = await page.locator(".hist-row").first().innerText();
check("历史含时间点", /看到 .+ · \d+:\d+/.test(historyText), historyText.replace(/\n/g, " "));

check("无页面脚本错误", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
