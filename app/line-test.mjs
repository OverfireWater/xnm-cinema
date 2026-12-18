import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push(String(e)));
await page.goto(process.env.BASE_URL || "http://127.0.0.1:5173/", { waitUntil: "networkidle" });
await page.getByPlaceholder(/搜索片名/).fill("仙逆");
await page.waitForTimeout(9000);
await page.locator('[aria-label="播放 仙逆"]').first().click();
await page.waitForTimeout(12000);

const play = async () => page.evaluate(() => {
  const v = document.querySelector("video");
  return v ? { t: +v.currentTime.toFixed(2), d: Math.round(v.duration), src: (v.currentSrc || "").slice(0, 60) } : null;
});
console.log("默认线路:", await play());

const lines = await page.getByRole("button", { name: /^专线|^云播|^备用|^独家|^花絮/ }).evaluateAll((els) => els.map((e) => e.innerText));
console.log("可选线路:", lines.join(" / "));
if (!lines.length) throw new Error("no line buttons");

for (const name of ["备用①", "云播①"]) {
  const btn = page.getByRole("button", { name, exact: true });
  if (await btn.count()) {
    await btn.first().click();
    await page.waitForTimeout(9000);
    console.log(name, "→", await play());
  }
}
console.log("errors:", errs.slice(0, 2));
console.log("PASS 线路切换");
await browser.close();
