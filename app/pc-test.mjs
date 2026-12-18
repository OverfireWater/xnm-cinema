// PC 端验收：左侧导航、原版 logo、我的已登录、版本更新、横排卡片、双板块详情、无直播
// 用法：node app/pc-test.mjs   线上：BASE=https://xnm.gzykzy.top/ node app/pc-test.mjs
import { chromium } from "playwright-core";

const base = process.env.BASE || "http://127.0.0.1:5173/";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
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

/* 1. 左侧 tab 导航 */
const layout = await page.evaluate(() => {
  const side = document.querySelector(".xnm-side");
  const head = document.querySelector(".xnm-head");
  const tab = document.querySelector(".xnm-tabbar");
  return {
    fixed: getComputedStyle(side).position,
    left: side?.getBoundingClientRect().left,
    headX: head?.getBoundingClientRect().x,
    tabX: tab?.getBoundingClientRect().x,
  };
});
check("左侧导航固定", layout.fixed === "fixed" && layout.left === 0, JSON.stringify(layout));
check("导航位于左侧", layout.headX < 240 && layout.tabX < 240, `headX=${layout.headX} tabX=${layout.tabX}`);
const tabs = await page.locator(".xnm-tabbar .xnm-tab").allInnerTexts();
check("三个 tab 均显示", tabs.join(",") === "首页,排行榜,我的", tabs.join(","));

/* 2. 直播板块移除 */
const cats = await page.locator(".xnm-cat").allInnerTexts();
check("分类无直播", !cats.includes("直播"), cats.join(","));
check("首页无直播内容", !(await page.locator("body").innerText()).includes("直播频道"));

/* 3. 原版 logo */
const logo = await page.locator(".xnm-logo").evaluate((img) => ({
  src: img.getAttribute("src"),
  w: img.naturalWidth,
}));
check("使用原版 logo", logo.src === "/logo.png" && logo.w > 0, `${logo.src} ${logo.w}px`);

/* 4. 卡片横排 + 自适应列 */
const cards = await page.evaluate(() => {
  const grid = document.querySelector(".xnm-grid");
  const p = document.querySelector(".xnm-grid .poster");
  const cs = getComputedStyle(p);
  return {
    display: cs.display,
    dir: cs.flexDirection,
    cols: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
  };
});
check("卡片横排", cards.display === "flex" && cards.dir === "row", JSON.stringify(cards));
check("卡片自适应多列", cards.cols >= 3, `${cards.cols} 列`);

/* 5. 版本更新入口 */
check("版本更新入口可见", await page.locator(".xnm-side-version").isVisible());
await page.locator(".xnm-side-version").click();
await page.waitForSelector(".ant-modal-container", { timeout: 10000 });
const updateText = await page.locator(".ant-modal-container").innerText();
check("版本更新面板", /版本更新/.test(updateText) && /已是最新版本/.test(updateText), updateText.replace(/\n/g, " ").slice(0, 60));
await page.keyboard.press("Escape");
await page.waitForTimeout(400);

/* 6. 我的：tab 可见、已登录头像与昵称 */
await page.locator(".xnm-tab", { hasText: "我的" }).click();
await page.waitForTimeout(500);
check("我的 tab 选中", (await page.locator(".xnm-tab.on").innerText()).includes("我的"));
const profile = await page.evaluate(() => {
  const img = document.querySelector(".profile-avatar img");
  return {
    avatar: img ? img.getAttribute("src") : "",
    loaded: img ? img.naturalWidth > 0 : false,
    name: document.querySelector(".profile-name")?.innerText,
  };
});
check("已登录头像", profile.avatar === "/avatar.svg" && profile.loaded, profile.avatar);
check("已登录昵称", profile.name && profile.name !== "未登录", profile.name);

/* 7. 详情页双板块 */
await page.locator(".xnm-searchbtn").click();
await page.locator(".search-field input").fill("仙逆");
await page.waitForFunction(() => document.querySelectorAll(".listcard").length > 0, { timeout: 60000 });
await page.locator(".listcard").first().click();
await page.waitForFunction(() => document.querySelector(".pc-detail-top"), { timeout: 60000 });
await page.waitForTimeout(800);
check("PC 详情页", (await page.locator(".detail-page.pc").count()) === 1);

const boxes = await page.evaluate(() => {
  const p = document.querySelector(".pc-media").getBoundingClientRect();
  const i = document.querySelector(".pc-info").getBoundingClientRect();
  const b = document.querySelector(".pc-detail-bottom").getBoundingClientRect();
  return { px: p.x, pr: p.right, ix: i.x, bottomY: b.y, infoBottom: i.bottom };
});
check("上板块左播放右信息", boxes.pr <= boxes.ix + 1, JSON.stringify(boxes));
check("下板块在上板块之下", boxes.bottomY > boxes.infoBottom, `bottom=${boxes.bottomY} info=${boxes.infoBottom}`);
check("左侧播放按钮", (await page.locator(".pc-media .detail-play").count()) === 1);
const lineCount = await page.locator(".pc-line").count();
check("右侧线路切换", lineCount > 0, `${lineCount} 条线路`);

/* 播放 */
await page.locator(".pc-media .detail-play").click();
await page.waitForFunction(() => document.querySelector(".pc-media .xp video"), { timeout: 90000 });
check("左侧窗口内播放", (await page.locator(".pc-media .xp video").count()) === 1);
await page.waitForTimeout(4200);
if (!(await page.locator(".xp-ctrl").count())) {
  await page.locator(".pc-media .xp").click({ position: { x: 20, y: 20 } });
  await page.waitForTimeout(300);
}
const chips = await page.locator(".xp-chip").allInnerTexts();
check("播放器倍速/放大/画中画", chips.includes("倍速") && chips.includes("放大") && chips.includes("画中画"), chips.join(","));
check("播放器全屏", (await page.locator('.xp-btn[aria-label="全屏"]').count()) === 1);
await page.locator(".xp-chip", { hasText: "倍速" }).click();
await page.waitForTimeout(200);
await page.locator(".xp-panel .xp-cell", { hasText: "1.5x" }).click();
await page.waitForTimeout(200);
const rate = await page.evaluate(() => document.querySelector(".pc-media video").playbackRate);
check("倍速生效", rate === 1.5, String(rate));
await page.locator(".xp-chip", { hasText: "放大" }).click();
await page.waitForTimeout(300);
check("放大生效", (await page.locator(".xp.is-zoom").count()) === 1);
await page.keyboard.press("Escape");
await page.waitForTimeout(300);

/* 下板块 */
const detailTabs = await page.locator(".pc-tabs .detail-tab").allInnerTexts();
check("下板块两个 tab", detailTabs.length === 2 && detailTabs[0].includes("选集") && detailTabs[1].includes("评论"), detailTabs.join(","));
const epInfo = await page.evaluate(() => {
  const g = document.querySelector(".pc-ep-grid");
  const cols = getComputedStyle(g).gridTemplateColumns.split(" ").length;
  return { cols, count: g.querySelectorAll(".ep").length };
});
check("选集最多 5 行", epInfo.count <= epInfo.cols * 5 && epInfo.count > 0, JSON.stringify(epInfo));
const pager = await page.locator(".pc-pager").innerText();
check("级数翻页按钮", /上一页/.test(pager) && /下一页/.test(pager), pager.replace(/\n/g, " "));
const firstP2 = await page
  .locator(".pc-page-btn", { hasText: "下一页" })
  .click()
  .then(() => page.locator(".pc-ep-grid .ep").first().innerText());
check("翻页切换级数", firstP2 === "第51集", firstP2);

await page.locator(".pc-tabs .detail-tab", { hasText: "评论" }).click();
await page.waitForFunction(() => document.querySelectorAll(".cm-row").length > 0, { timeout: 60000 });
check("评论列表展示", (await page.locator(".cm-row").count()) > 0);
check("无评论输入框", (await page.locator(".cm-inputbar").count()) === 0);

check("无页面脚本错误", errors.length === 0, errors.slice(0, 3).join(" | "));
await page.screenshot({ path: "/tmp/xnm-pc-accept.png", fullPage: false });
await browser.close();
process.exit(failed ? 1 : 0);
