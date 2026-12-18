import { chromium } from "playwright-core";
const url = process.env.BASE_URL || "http://127.0.0.1:5173/";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: "networkidle" });

for (const kw of ["庆余年", "三体", "狂飙", "流浪地球"]) {
  await page.getByPlaceholder(/搜索片名/).fill(kw);
  await page.waitForTimeout(9000);
  const n = await page.locator('[aria-label^="播放 "]').count();
  const titles = await page
    .locator('[aria-label^="播放 "]')
    .evaluateAll((els) => els.slice(0, 3).map((e) => e.getAttribute("aria-label").replace(/^播放 /, "")));
  console.log(kw, "→", n, "条", titles.join(" / "));
  if (!n) throw new Error("live search failed: " + kw);
}

await page.getByPlaceholder(/搜索片名/).fill("仙逆");
await page.waitForTimeout(9000);
await page.locator('[aria-label="播放 仙逆"]').first().click();
await page.waitForTimeout(12000);
const st = await page.evaluate(() => {
  const v = document.querySelector("video");
  return v ? { t: +v.currentTime.toFixed(2), d: Math.round(v.duration), src: (v.currentSrc || "").slice(0, 70) } : null;
});
console.log("player:", st);
if (!st || !(st.t > 0.3)) throw new Error("live playback failed");
console.log("pageerrors:", errors.slice(0, 2));
console.log("PASS 原版实时搜索 + 播放");
await browser.close();
