// 真实片库验收。只等待实际播放、选中线路和集号变化。
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
page.setDefaultTimeout(60000);
try {
  await page.goto(process.env.BASE || process.env.BASE_URL || "http://127.0.0.1:5173/");
  const input = page.locator(".xnm-topsearch input");
  await input.fill("仙逆");
  await input.press("Enter");
  await page.locator('.search-page .listcard[title="仙逆"]').first().click();
  await page.locator(".pc-detail-top").waitFor();
  assert.equal(await page.locator(".pc-title").innerText(), "仙逆");
  console.log("PASS 真实搜索进入仙逆详情");
  const lines = page.locator(".pc-line");
  const toggle = page.locator(".line-toggle");
  async function expand() {
    if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) === "false") {
      await toggle.click();
      await page.locator(".pc-lines-extra").waitFor();
    }
  }
  await expand();
  const names = await lines.locator("span").allInnerTexts();
  assert(names.length > 1);
  console.log("PASS 可切换线路", names.join(" / "));
  const current = () => page.locator(".pc-line.on span").innerText();
  const playing = async () => {
    await page.waitForFunction(
      () => {
        const video = document.querySelector(".xp video");
        return video && !video.paused && video.readyState >= 2 && video.currentTime > 0.4;
      },
      null,
      { timeout: 120000 },
    );
    assert.equal(await page.locator(".pc-ep-grid .ep.on").innerText(), "第02集");
    assert.equal(await page.locator(".xp-fail").count(), 0);
  };
  await page.locator('.pc-ep-grid .ep[title="第02集"]').click();
  await playing();
  const original = await current();
  console.log("PASS 默认线路实播第二集", original);
  const alternatives = names.filter((name) => name !== original);
  const targets = ["备用①", "云播①"].filter((name) => alternatives.includes(name));
  if (!targets.length) targets.push(alternatives[0]);
  for (const name of targets) {
    await expand();
    await page.locator(".xp video").evaluate((video) => {
      window.switched = false;
      video.addEventListener(
        "playing",
        () => {
          window.switched = true;
        },
        { once: true },
      );
    });
    await lines.getByText(name, { exact: true }).click();
    await page.waitForFunction(() => window.switched, null, { timeout: 120000 });
    await playing();
    const result = await current();
    assert(names.includes(result));
    if (result !== name)
      await page.getByText(`当前线路不可用，已切换到「${result}」`, { exact: true }).waitFor();
    console.log(`PASS 手动换源后保持第二集 ${name} → ${result}`);
  }
  await page.locator(".xp").hover();
  await page.locator(".xp-title-line").waitFor();
  assert.equal(await page.locator(".xp-title-line").innerText(), await current());
  await page.screenshot({ path: "/tmp/qj243-live-line.png" });
  assert.deepEqual(errs, []);
  console.log("PASS 线路切换");
} finally {
  await browser.close();
}
