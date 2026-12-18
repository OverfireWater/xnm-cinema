// 本地/线上验收：9 项修复逐项检查。
// 用法：node app/accept-test.mjs  （BASE 可覆盖，默认本地开发地址）
import { chromium } from "playwright-core";

const base = process.env.BASE || "http://127.0.0.1:5173/";  // 线上：BASE=https://xnm.gzykzy.top/
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error" && !/\b(404|400|502)\b/.test(m.text()))
    errors.push(m.text().slice(0, 160));
});

let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " " + extra : ""}`);
  if (!ok) failed++;
};

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

/* 1. 首页无外链：没有「前往xx」弹窗入口，货架全部可点进详情 */
const posters = await page.locator(".xnm-grid .poster").count();
check("首页货架条目", posters > 0, `${posters} 个`);
await page.locator(".xnm-grid .poster").first().click();
await page.waitForFunction(() => document.querySelector(".detail-title"), { timeout: 60000 });
check("首页条目进入站内详情", (await page.locator(".ant-modal-content").count()) === 0);
await page.locator(".detail-back").click();
await page.waitForTimeout(400);

/* 3. 无用户手册 */
check("无用户手册", (await page.locator("text=用户使用手册").count()) === 0);

/* 4. 备案号在内容区底部，非 fixed，在 tabbar 之上 */
const icpInfo = await page.locator(".xnm-icp").evaluate((el) => {
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const tab = document.querySelector(".xnm-tabbar")?.getBoundingClientRect();
  return { pos: cs.position, bottom: r.bottom, tabTop: tab?.top, text: el.innerText };
});
check("备案号非 fixed", icpInfo.pos !== "fixed", icpInfo.pos);
check("备案号内容", icpInfo.text.includes("蜀ICP备2023033701号"));
/* 滚到页面底部后，备案号应恰好停在 Tab 栏上方（随内容滚动，不悬浮） */
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await page.waitForTimeout(300);
const icpAfter = await page.locator(".xnm-icp").evaluate((el) => {
  const r = el.getBoundingClientRect();
  const tab = document.querySelector(".xnm-tabbar")?.getBoundingClientRect();
  return { bottom: r.bottom, tabTop: tab?.top };
});
check(
  "备案号随内容滚动并停在 Tab 栏上方",
  Math.abs(icpAfter.bottom - icpAfter.tabTop) < 2,
  `bottom=${icpAfter.bottom.toFixed(1)} tabTop=${icpAfter.tabTop?.toFixed(1)}`,
);
await page.evaluate(() => window.scrollTo(0, 0));

/* 5. 无复刻/模仿/参考文案 */
const bodyText = await page.locator("body").innerText();
check("无复刻/模仿/参考文案", !/复刻|模仿|参考/.test(bodyText));

/* 6. 我的页无 分享APP/留言求片/系统消息 */
await page.locator(".xnm-tab", { hasText: "我的" }).click();
await page.waitForTimeout(400);
const meText = await page.locator("body").innerText();
check("我的页无三入口", !/分享APP|留言求片|系统消息/.test(meText));

/* 2. 选集弹出式 + 8. 顶部内嵌播放 + 9. 播放器控件 */
await page.locator(".xnm-searchbtn").click();
await page.locator(".search-field input").fill("仙逆");
await page.waitForFunction(() => document.querySelectorAll(".listcard").length > 0, { timeout: 60000 });
await page.locator(".listcard").first().click();
await page.waitForFunction(() => document.querySelector(".detail-title"), { timeout: 60000 });
const epRow = await page.locator(".ep-row .ep").count();
check("选集只露出 3 个", epRow === 3, `${epRow} 个`);
check("默认无选集面板", !(await page.locator(".xnm-sheet.open").count()));
await page.locator(".eps-title, .eps-more").first().click();
await page.waitForTimeout(350);
check("点击弹出选集面板", (await page.locator(".xnm-sheet.open .ep-grid.full .ep").count()) > 3);
await page.locator(".xnm-sheet.open .ep-grid.full .ep").nth(1).click();
await page.waitForFunction(() => document.querySelector(".detail-media .xp video"), { timeout: 60000 });
check("选集后开始内嵌播放", (await page.locator(".detail-media .xp video").count()) === 1);
check("无播放弹窗", (await page.locator(".ant-modal-content").count()) === 0);
await page.waitForFunction(
  () => {
    const v = document.querySelector(".detail-media video");
    return v && !v.paused && v.currentTime > 0.4 && v.readyState >= 2;
  },
  { timeout: 120000 },
);
check("内嵌播放器播放中", true);
await page.waitForTimeout(4200); // 控制层自动隐藏后
check("控制层自动隐藏", (await page.locator(".xp-ctrl").count()) === 0);
await page.locator(".detail-media .xp").click({ position: { x: 20, y: 20 } });
await page.waitForTimeout(250);
check("点击唤出控制层", (await page.locator(".xp-ctrl").count()) === 1);
check(
  "播放器控制项",
  (await page.locator('.xp-chip:has-text("选集")').count()) > 0 &&
    (await page.locator('.xp-chip:has-text("倍速")').count()) > 0,
);
check("进度条与时间", (await page.locator(".xp-bar").count()) === 1 && /\d+:\d+/.test(await page.locator(".xp-time").innerText()));
await page.locator('.xp-chip:has-text("倍速")').click();
await page.waitForTimeout(250);
check("倍速面板", (await page.locator(".xp-panel .xp-cell").count()) >= 5);
await page.locator(".xp-panel .xp-cell", { hasText: "1.5x" }).click();
await page.waitForTimeout(200);
const rate = await page.evaluate(() => document.querySelector(".detail-media video").playbackRate);
check("倍速生效", rate === 1.5, String(rate));
await page.locator(".detail-media .xp").click();
await page.waitForTimeout(200);
await page.locator(".detail-media .xp").click();
await page.waitForTimeout(200);

/* 7. 评论 */
await page.locator(".detail-tab", { hasText: "讨论" }).click();
await page.waitForFunction(() => document.querySelectorAll(".cm-row").length > 0, { timeout: 60000 });
const cmCount = await page.locator(".cm-row").count();
check("评论列表加载", cmCount > 0, `${cmCount} 条`);
check("评论含用户名与内容", (await page.locator(".cm-name").first().innerText()).length > 0 && (await page.locator(".cm-content").first().innerText()).length > 0);
const cmHead = await page.locator(".cm-head").innerText();
check("评论总数", /\d+ 条/.test(cmHead), cmHead.replace(/\n/g, " "));
await page.locator(".cm-inputrow input").fill("测试评论一条");
await page.locator(".cm-send").click();
await page.waitForTimeout(300);
check("发布评论", (await page.locator(".cm-content", { hasText: "测试评论一条" }).count()) === 1);

const record = await page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem("xnm.v1.history") || "{}");
  return Object.values(h)[0] || null;
});
check("观看记录写入", !!record && record.time > 0, record ? `第${record.index + 1}集 ${record.time.toFixed(1)}s` : "");

check("无页面脚本错误", errors.length === 0, errors.slice(0, 3).join(" | "));
await page.screenshot({ path: "/tmp/xnm-accept.png", fullPage: false });
await browser.close();
process.exit(failed ? 1 : 0);
