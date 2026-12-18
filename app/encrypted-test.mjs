import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push(String(e)));
const resolves = [];
page.on("response", async (r) => {
  if (r.url().includes("/api/resolve")) {
    let j = {};
    try { j = await r.json(); } catch {}
    resolves.push({ status: r.status(), out: j.url || j.error, cached: j.cached });
  }
});
await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle" });
await page.getByPlaceholder(/搜索片名/).fill("仙逆");
await page.waitForTimeout(10000);
await page.waitForSelector('[aria-label="播放 仙逆"]', { timeout: 30000 });
await page.locator('[aria-label="播放 仙逆"]').first().click();
const play = () => page.evaluate(() => {
  const v = document.querySelector("video");
  return v ? { t: +v.currentTime.toFixed(2), d: Number.isFinite(v.duration) ? Math.round(v.duration) : 0, src: (v.currentSrc || "").slice(0, 80), ready: v.readyState, paused: v.paused } : null;
});
const playable = () => page.waitForFunction(() => {
  const v = document.querySelector("video");
  return v && !v.paused && v.currentTime > 0.5 && v.readyState >= 2;
}, { timeout: 45000 });
const lineShown = (name) => page.getByRole("button", { name, exact: true })
  .first()
  .waitFor({ state: "visible", timeout: 30000 })
  .then(() => page.waitForFunction((n) => {
    const btns = [...document.querySelectorAll(".ant-modal-body button")];
    const b = btns.find((e) => (e.textContent || "").trim() === n);
    return b && /ant-btn-primary/.test(b.className);
  }, name, { timeout: 90000 }));
await playable();
console.log("默认线路:", await play());
await page.waitForTimeout(1500);
const names = ["专线①", "专线②", "专线③", "花絮①", "独家①", "云播①", "备用①"];
for (const name of names) {
  const btn = page.getByRole("button", { name, exact: true });
  if (!(await btn.count())) { console.log(name, "missing button"); continue; }
  const before = resolves.length;
  const t0 = Date.now();
  await btn.first().click();
  try {
    await lineShown(name);
    await playable();
    console.log(name, "OK", Date.now() - t0, "ms", await play(), "resolve", resolves.slice(before));
  } catch {
    console.log(name, "TIMEOUT", Date.now() - t0, "ms", await play(), "resolve", resolves.slice(before));
  }
}
console.log("pageerrors:", errs.slice(0, 3));
await browser.close();
