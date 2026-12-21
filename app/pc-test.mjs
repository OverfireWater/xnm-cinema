// PC 端验收：左侧导航、全局搜索 header、站点标识、个人页卡片、版本更新、纵向卡片、双板块详情、真实数据
// 用法：node app/pc-test.mjs   线上：BASE=https://xnm.gzykzy.top/ node app/pc-test.mjs
import { checkHeader, checkProfile, checkMediaCards } from "./navigation-checks.mjs";
import { chromium } from "playwright-core";

const base = process.env.BASE || "http://127.0.0.1:5173/";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
const apiErrors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("response", (r) => {
  if (r.url().includes("/api/") && !r.url().includes("/api/img") && r.status() >= 500)
    apiErrors.push(`${r.status()} ${r.url().slice(0, 100)}`);
});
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
await page.waitForFunction(
  () => {
    const img = document.querySelector(".xnm-grid img");
    return img && img.naturalWidth > 0;
  },
  null, { timeout: 60000 },
);
await page.waitForTimeout(800);

/* 0. 首页顶部 header + 搜索栏 */
const homeHead = await page.evaluate(() => {
  const top = document.querySelector(".xnm-topbar");
  const side = document.querySelector(".xnm-side .xnm-searchbtn");
  return {
    top: top ? getComputedStyle(top).display : "none",
    side: side ? getComputedStyle(side).display : "none",
    topTabs: document.querySelectorAll(".xnm-topbar .xnm-tab").length,
    search: !!document.querySelector(".xnm-topbar .xnm-topsearch"),
  };
});
check("首页顶部 header", homeHead.top === "flex" && homeHead.search, JSON.stringify(homeHead));
check("header 不含三个 tab", homeHead.topTabs === 0);
check("首页隐藏左上角搜索", homeHead.side === "none", homeHead.side);

/* 隐藏页面主滚动条，验证实际键盘操作。滚轮与封面同步的断言在详情页。 */
check('主滚动条隐藏且内部列表仍有浅色细条', await page.evaluate(() => {
  const root = getComputedStyle(document.documentElement);
  const side = getComputedStyle(document.querySelector('.xnm-side'));
  return root.scrollbarWidth === 'none' && side.scrollbarWidth === 'thin' && side.scrollbarColor !== 'auto';
}));
for (const key of ['PageDown', 'End', 'Home']) {
  const start = await page.evaluate(() => window.scrollY);
  await page.keyboard.press(key);
  await page.waitForFunction(([key, start]) => {
    if (key === 'End') return innerHeight + scrollY >= document.documentElement.scrollHeight - 1;
    return key === 'Home' ? scrollY === 0 : scrollY > start;
  }, [key, start]);
  const end = await page.evaluate(() => window.scrollY);
  check(`${key} 控制页面实际滚动`, key === 'Home' ? end < start : end > start, `${start} → ${end}`);
}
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
const tint = await page.locator('.xnm-side').evaluate(side => {
  const css = getComputedStyle(side);
  const rgb = color => color.match(/[0-9.]+/g).map(Number);
  const lum = color => color.reduce((sum, v, i) => sum + [0.2126,0.7152,0.0722][i] *
    (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0);
  const marker = getComputedStyle(side.querySelector('.xnm-side-indicator')).backgroundColor;
  const version = rgb(getComputedStyle(side.querySelector('.xnm-side-version')).backgroundColor);
  const left = [31,170,75].map(v => 255 * 0.88 + v * 0.12);
  const versionBg = left.map((v,i) => v * (1 - version[3]) + version[i] * version[3]);
  const ratios = [...side.querySelectorAll('.xnm-brand,.xnm-cat,.xnm-tab,.xnm-side-version,.xnm-side-version b')].map(el => {
    const bg = el.matches('.on') ? rgb(marker) : el.closest('.xnm-side-version') ? versionBg : left;
    return (lum(bg) + 0.05) / (lum(rgb(getComputedStyle(el).color)) + 0.05);
  });
  return { gradient: css.backgroundImage, base: css.backgroundColor, marker, contrast: Math.min(...ratios) };
});
check('整栏白底品牌绿从左至中点渐隐', tint.base === 'rgb(255, 255, 255)' &&
  /linear-gradient\(to right, rgba\(31, 170, 75, 0.12\), rgba\(0, 0, 0, 0\) 50%\)/.test(tint.gradient), tint.gradient);
check('选中块不受渐变覆盖，侧栏文字对比度 ≥ 4.5', tint.marker === 'rgb(234, 249, 230)' && tint.contrast >= 4.5, String(tint.contrast));
await page.screenshot({path: '/tmp/qj243-sidebar.png'});
const tabs = await page.locator(".xnm-tabbar .xnm-tab").allInnerTexts();
const homeButton = page.locator(".xnm-cat", { hasText: "首页" });
check("PC 保留唯一首页入口", tabs.join(",") === "排行榜,我的" &&
  await page.getByRole("button", { name: "首页", exact: true }).count() === 1, tabs.join(","));
await checkHeader(page, check, "首页");

/* 2. 直播板块移除 */
const cats = await page.locator(".xnm-cat").allInnerTexts();
check("分类无直播", !cats.includes("直播"), cats.join(","));
check("首页无直播内容", !(await page.locator("body").innerText()).includes("直播频道"));

/* 3. 站点名称、标签页标题与图标 */
const logo = await page.locator('.xnm-logo').evaluate(async img => {
  await img.decode();
  return { src: img.src, icon: document.querySelector('link[rel="icon"]').href, width: img.naturalWidth };
});
check('站点与标签页共用青橘图标', logo.src === logo.icon && logo.src.endsWith('/media/qingju.svg') && logo.width > 0);
check('青橘放映室标题与页头', await page.title() === '青橘放映室' &&
  (await page.locator('.xnm-brand').innerText()).trim() === '青橘' &&
  await page.locator('h1.sr-only').innerText() === '青橘放映室首页');

/* 4. 纵向大卡片 + 自适应列 + 真实数据 */
const cards = await page.evaluate(() => {
  const grid = document.querySelector(".xnm-grid");
  const p = document.querySelector(".xnm-grid .poster");
  const img = p.querySelector("img");
  const title = p.querySelector(".poster-title");
  const pr = p.getBoundingClientRect();
  const ir = img?.getBoundingClientRect();
  const tr = title.getBoundingClientRect();
  return {
    display: getComputedStyle(p).display,
    cols: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
    imgWidth: ir?.width,
    cardWidth: pr.width,
    imgBottom: ir?.bottom,
    titleTop: tr.top,
    posterWidth: pr.width,
    shelvesFailed: document.querySelectorAll(".shelf-fail").length,
    firstImg: img?.naturalWidth || 0,
  };
});
check("卡片纵向结构", cards.display === "block" && Math.abs(cards.imgWidth - cards.cardWidth) < 1 && cards.titleTop >= cards.imgBottom, JSON.stringify(cards));
check("卡片从左到右多列", cards.cols >= 4, `${cards.cols} 列`);
check("卡片使用大封面", cards.posterWidth >= 160, `${cards.posterWidth.toFixed(0)}px`);
check("开发服务真实数据", cards.shelvesFailed === 0 && cards.firstImg > 0, `封面 ${cards.firstImg}px`);
check("无 API 5xx", apiErrors.length === 0, apiErrors.slice(0, 2).join(" | "));

/* 4.1 主内容圆角卡片 */
const mainCard = await page.evaluate(() => {
  const m = document.querySelector(".xnm-main");
  const cs = getComputedStyle(m);
  return { margin: cs.margin, padding: cs.padding, radius: cs.borderRadius, bg: cs.backgroundColor };
});
check("主内容 10px 留白", mainCard.margin === "10px" && mainCard.padding === "10px", JSON.stringify(mainCard));
check("主内容圆角卡片", parseFloat(mainCard.radius) >= 12 && mainCard.bg === "rgb(255, 255, 255)", `${mainCard.radius} ${mainCard.bg}`);

// 直接测量实际卡片边缘，避免只检查网格轨道数时漏掉宽屏空列。
async function checkGrid(label, selector, minColumns) {
  await page.locator(selector).first().waitFor({ timeout: 60000 });
  for (const width of [1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 1000 });
    if (label === "首页") {
      await page.waitForFunction((minimum) => document.querySelector(".xnm-grid")?.children.length >= minimum,
        width === 2560 ? 11 : width === 1920 ? 8 : 6, { timeout: 10000 });
    }
    const metrics = await page.evaluate((selector) => {
      const main = document.querySelector(".xnm-main");
      const style = getComputedStyle(main);
      const cards = [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect());
      const first = cards[0];
      const right = Math.max(...cards.map((card) => card.right));
      const cover = document.querySelector(`${selector} :is(.poster-img,.listcard-pic)`).getBoundingClientRect();
      return {
        margin: style.margin, padding: style.padding,
        columns: cards.filter((card) => Math.abs(card.top - first.top) < 1).length,
        cardWidth: Math.round(first.width),
        ratio: cover.width / cover.height,
        gap: main.getBoundingClientRect().right - parseFloat(style.paddingRight) - right,
        edge: document.documentElement.clientWidth - right,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    }, selector);
    check(`${label} ${width}px 贴齐内容右边缘`,
      metrics.margin === "10px" && metrics.padding === "10px" && metrics.columns >= minColumns &&
      Math.abs(metrics.ratio - (width >= 1600 ? 0.8 : 0.75)) < 0.01 && Math.abs(metrics.gap) < 1 && Math.abs(metrics.edge - 20) < 1 && !metrics.overflow, JSON.stringify(metrics));
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}
async function checkSideSlide(target, label) {
  const marker = page.locator('.xnm-side-indicator');
  await marker.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  const start = await marker.boundingBox();
  const before = await target.boundingBox();
  await target.click();
  const motion = await marker.evaluate(el => {
    const animation = el.getAnimations().find(a => a.transitionProperty === 'transform');
    if (!animation) return null;
    animation.pause();
    animation.currentTime = animation.effect.getTiming().duration / 2;
    const middle = el.getBoundingClientRect().top;
    animation.finish();
    const end = el.getBoundingClientRect();
    const active = document.querySelector('.xnm-side .on').getBoundingClientRect();
    return { middle, end: end.top, aligned: ['x', 'y', 'width', 'height'].every(k => Math.abs(end[k] - active[k]) < 1) };
  });
  const after = await target.boundingBox();
  check(`侧栏${label}时整块滑动，按钮位置不变`, motion?.aligned &&
    (motion.middle - start.y) * (motion.end - motion.middle) > 0 &&
    Math.abs(after.y - motion.end) < 1 && before.y === after.y && before.x === after.x,
    JSON.stringify({ start: start.y, ...motion }));
}
await checkGrid("首页", ".xnm-grid .poster", 6);
await checkSideSlide(page.locator(".xnm-cat", { hasText: "电影" }), "首页切到电影");
await checkGrid("分类", ".xnm-grid.wide .poster", 6);
await checkHeader(page, check, "分类");
await checkSideSlide(homeButton, "电影切回首页");

const homeUrl = page.url();
const homeInput = page.locator(".xnm-topsearch input");
await homeInput.click();
check("无缓存时隐藏最近搜索", !(await page.locator('.recent-searches').count()));
check("移除左上角下载和历史入口", await page.locator('.xnm-head .xnm-iconbtn').count() === 0);
await page.locator('.search-options [aria-selected]').first().waitFor();
check("首页点击就地展示片名", page.url() === homeUrl && !(await page.locator(".search-page").count()));
await homeInput.fill("仙逆");
const suggestion = page.getByRole("option", { name: "仙逆", exact: true });
await suggestion.waitFor({ timeout: 60000 });
const inputBox = await homeInput.boundingBox();
const optionBox = await suggestion.boundingBox();
check("真实候选位于搜索框下方且输入不跳转", page.url() === homeUrl && optionBox.y >= inputBox.y + inputBox.height);
await suggestion.click();
await page.locator(".search-page .listcard").first().waitFor({ timeout: 60000 });
check("点击候选进入搜索结果", new URL(page.url()).searchParams.get("q") === "仙逆");
await checkGrid("搜索结果", ".search-page .listcard", 3);
await checkHeader(page, check, "搜索结果");
check("搜索结果回显关键词", await homeInput.inputValue() === "仙逆");
await homeInput.fill("遮天");
check("编辑时保留上次搜索结果", new URL(page.url()).searchParams.get("q") === "仙逆" && await page.locator(".listcard").first().isVisible());
await page.locator(".xnm-topbar button[type=submit]").click();
await page.locator(".search-page .listcard", { hasText: "遮天" }).first().waitFor({ timeout: 60000 });
check("搜索按钮确认后更新结果", new URL(page.url()).searchParams.get("q") === "遮天");
await homeButton.click();

await homeInput.click();
const recent = page.locator('.recent-searches [role=option]');
check("已提交关键词按最近搜索排列", (await recent.allInnerTexts()).join(",") === "遮天,仙逆");
await recent.last().click();
await page.locator('.search-page .listcard').first().waitFor();
check("点缓存项直接搜索", new URL(page.url()).searchParams.get('q') === '仙逆');
await homeButton.click();
await homeInput.click();
check("缓存去重并移到首位", (await recent.allInnerTexts()).join(",") === "仙逆,遮天");
await homeInput.press('Escape');

/* 5. 版本更新入口 */
check("版本更新入口可见", await page.locator(".xnm-side-version").isVisible());
await page.locator(".xnm-side-version").click();
await page.waitForSelector(".ant-modal-container", { timeout: 10000 });
const updateText = await page.locator(".ant-modal-container").innerText();
check("版本更新面板", /版本更新/.test(updateText) && /当前版本/.test(updateText) && /v\d+\.\d+\.\d+/.test(updateText) && !/已是最新版本/.test(updateText), updateText.replace(/\n/g, " ").slice(0, 60));
await page.keyboard.press("Escape");
await page.waitForTimeout(400);

/* 6. 我的：tab 可见、已登录头像与昵称 */
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.locator(".xnm-tab", { hasText: "我的" }).click();
check('减少动态效果时侧栏立即对齐', await page.locator('.xnm-side-indicator').evaluate(el => {
  const active = document.querySelector('.xnm-tab.on');
  return el.getAnimations().length === 0 && Math.abs(el.getBoundingClientRect().top - active.getBoundingClientRect().top) < 1;
}));
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.locator(".profile-avatar img").evaluate((img) => img.decode());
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

for (const width of [1024, 1920, 1440]) await checkProfile(page, check, width);
await checkMediaCards(page, check, [1024, 1920, 2560, 1440]);
await page.locator('.xnm-tab', {hasText:'我的'}).click();
await page.locator('.profile-page').waitFor();
await homeButton.click();
await page.locator(".xnm-section").first().waitFor();
check("我的页可从分类区返回首页", page.url() === homeUrl && await homeButton.isVisible());
await checkSideSlide(page.locator(".xnm-tab", { hasText: "排行榜" }), "首页切到排行榜");
await page.locator(".detail-tab", { hasText: "本周热播" }).waitFor();
await checkHeader(page, check, "排行榜");

/* 7. 详情页双板块 */
await homeInput.click();
// 上游偶发正常响应但列表为空。只有出现明确的空结果才重输，最终必须命中真实候选。
for (let attempt = 0; attempt < 3; attempt++) {
  await homeInput.fill("仙逆");
  await suggestion.or(page.getByText('暂无候选片名', {exact: true})).waitFor({timeout: 60000});
  if (await suggestion.isVisible()) break;
  if (attempt < 2) {
    await homeInput.clear();
    await page.locator('.recent-searches').waitFor();
  }
}
await suggestion.waitFor({ timeout: 60000 });
check("顶部搜索保留排行榜", await page.locator(".detail-tab", { hasText: "本周热播" }).isVisible());
await homeInput.press("Escape");
check("Esc 收起候选", !(await page.locator(".search-options").isVisible()));
await homeInput.press("Enter");
await page.locator(".search-page .listcard").first().waitFor({ timeout: 60000 });
check("回车进入搜索结果", new URL(page.url()).searchParams.get("q") === "仙逆");
await page.locator(".listcard").first().click();
await page.waitForFunction(() => document.querySelector(".pc-detail-top"), { timeout: 60000 });
await page.waitForTimeout(800);
check("PC 详情页", (await page.locator(".detail-page.pc").count()) === 1);
check("详情页没有残留的侧栏选中色块", await page.locator('.xnm-side-indicator').isHidden());

await checkHeader(page, check, "详情");
const back = page.getByRole('button', {name:'返回上一页'});
check('详情左上角返回按钮', await back.isVisible() && (await back.boundingBox()).x < (await homeInput.boundingBox()).x);
await back.click();
await page.locator('.search-page .listcard').first().waitFor();
check('返回原搜索结果和关键词', await homeInput.inputValue() === '仙逆' && new URL(page.url()).searchParams.get('q') === '仙逆');
await page.locator('.search-page .listcard').first().click();
await page.locator('.pc-detail-top').waitFor();
const toggle = page.locator('.line-toggle');
async function resizeDetail(width) {
  await page.setViewportSize({width, height: 900});
  // 等待 ResizeObserver 将线路重排为当前宽度的一行，再记录滚动起点。
  await page.waitForFunction(() => {
    const grid = document.querySelector('.pc-lines');
    return grid.children.length === getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  }, null, {timeout: 10000});
}
async function transitionLines(open, width) {
  await toggle.click();
  const motion = await page.locator('.pc-lines-more').evaluate(async el => {
    const animations = el.getAnimations();
    const row = animations.find(a => a.transitionProperty === 'grid-template-rows');
    if (!row) return null;
    const duration = row.effect.getTiming().duration;
    for (const anim of animations) { anim.pause(); anim.currentTime = duration / 2; }
    const opacity = +getComputedStyle(el).opacity;
    const middle = el.offsetHeight, full = el.firstElementChild.scrollHeight;
    for (const anim of animations) anim.play();
    await Promise.all(animations.map(a => a.finished));
    return {duration, opacity, middle, full};
  });
  check(`${width}px 线路${open ? '展开' : '收起'}有高度及透明度中间帧`, motion && motion.duration >= 200 && motion.duration <= 300 &&
    motion.middle > 0 && motion.middle < motion.full && motion.opacity > 0 && motion.opacity < 1, JSON.stringify(motion));
  if (!open) await page.locator('.pc-lines-extra').waitFor({state:'detached'});
}
for (const width of [1440, 1920, 2560, 1024, 1440]) {
  await resizeDetail(width);
  const first = await page.locator('.pc-media').boundingBox();
  const info = await page.locator('.pc-info').boundingBox();
  const folded = await page.locator('.pc-line').count();
  await transitionLines(true, width);
  const state = await page.evaluate(() => {
    const lines = [...document.querySelectorAll('.pc-line')];
    const panel = document.querySelector('.pc-info');
    const left = document.querySelector('.pc-media').getBoundingClientRect();
    const right = panel.getBoundingClientRect();
    return {
      count: lines.length, rows: new Set(lines.map(el=>el.offsetTop)).size,
      aligned: left.top === right.top && left.bottom === right.bottom,
      nestedScroll: panel.scrollHeight > panel.clientHeight + 1,
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  check(`${width}px 详情等高且线路展开换行`, first.y === info.y && first.height === info.height && state.rows > 1 && state.count > folded && state.aligned && !state.nestedScroll && !state.overflow, JSON.stringify({height: first.height, folded, ...state}));
  await transitionLines(false, width);
  check(`${width}px 线路收起`, await page.locator('.pc-line').count() === folded);
}
await page.emulateMedia({ reducedMotion: 'reduce' });
await toggle.click();
await page.locator('.pc-lines-extra').waitFor();
check('减少动态效果时线路展开无动画', await page.locator('.pc-lines-more').evaluate(el => el.getAnimations().length === 0 && el.offsetHeight > 0));
await page.screenshot({path:'/tmp/qj243-lines.png'});
await toggle.click();
check('减少动态效果时线路立即收起', await page.locator('.pc-lines-extra').count() === 0);
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.locator('.pc-tabs .detail-tab', {hasText:'评论'}).click();
await page.locator('.cm-row').first().waitFor();
// 封面和播放图标应随左栏同步移动，滚动时相对左栏的位置和尺寸保持不变。
const scrollMetrics = () => page.evaluate(() => {
  const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
  const left = rect('.pc-media'), right = rect('.pc-info');
  const cover = rect('.pc-media .detail-media > img'), play = rect('.pc-media .detail-play > span');
  return {
    y: scrollY, left: left.top, bottom: left.bottom, right: right.top, title: rect('.pc-title').top,
    aligned: left.top === right.top && left.height === right.height,
    coverY: cover.top, playY: play.top, header: rect('.xnm-topbar').top,
    relative: [cover, play].flatMap(r => [r.left - left.left, r.top - left.top, r.width, r.height]),
    tabs: rect('.pc-tabs').top, overflow: document.documentElement.scrollWidth > innerWidth,
  };
});
for (const width of [1024, 1920, 2560, 1440]) {
  await resizeDetail(width);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.pc-media img').evaluate(img => img.decode());
  const start = await scrollMetrics();
  for (const [target, wheel] of [['.pc-media', 120], ['.pc-info', 120], ['.pc-media', -120], ['.pc-info', -120]]) {
    const box = await page.locator(target).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const before = await scrollMetrics();
    await page.mouse.wheel(0, wheel);
    await page.waitForFunction(([y, direction]) => (scrollY - y) * direction > 0, [before.y, wheel], {timeout: 3000});
    const after = await scrollMetrics();
    const delta = after.y - before.y;
    check(`${width}px ${target} ${wheel > 0 ? '下滚' : '上滚'}时封面、播放图标和两栏同步移动`,
      after.aligned && after.header === 0 && !after.overflow &&
      ['left', 'right', 'title', 'coverY', 'playY'].every(key => Math.abs(before[key] - after[key] - delta) < 1) &&
      after.relative.every((value, i) => Math.abs(value - start.relative[i]) < 1),
      JSON.stringify({delta, cover: before.coverY - after.coverY, play: before.playY - after.playY}));
  }
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const end = await scrollMetrics();
  check(`${width}px 上半区可滚出视口，评论栏紧贴头栏`, end.tabs === 60 && end.bottom <= end.tabs && end.coverY < 0);
  await page.evaluate(() => scrollTo(0, 0));
  const restored = await scrollMetrics();
  check(`${width}px 返回页首时封面及两栏复位`, restored.aligned && restored.left === start.left && restored.coverY === start.coverY);
}
await page.locator('.pc-tabs .detail-tab', {hasText:'选集'}).click();
const pcOrder = page.locator('.pc-tabs .ep-order');
await pcOrder.getByText('倒序').click();
check('PC 倒序按总集数从末集起排', await pcOrder.getByText('倒序').getAttribute('aria-pressed') === 'true' &&
  await page.locator('.pc-ep-grid .ep').first().innerText() === `第${await page.locator('.pc-tabs .cnt').first().innerText()}集`);
await pcOrder.getByText('顺序').click();
check('PC 恢复顺序并保存', await pcOrder.getByText('顺序').getAttribute('aria-pressed') === 'true' &&
  await page.evaluate(() => localStorage.getItem('xnm.v1.eporder')) === 'asc');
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
await page.mouse.move(8, 10);
await page.locator(".pc-media .xp-ctrl").waitFor({state: "hidden"});
await page.locator(".pc-media .xp").hover({position: {x: 80, y: 90}});
await page.locator(".pc-media .xp-ctrl").waitFor();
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
