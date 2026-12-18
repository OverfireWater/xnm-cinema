import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
const out = await page.evaluate(async () => {
  const headers = {
    "content-type": "text/plain",
    "x-xnm-ua": "Dart/3.13 (dart:io)",
    "x-xnm-platform": "android",
  };
  try {
    const r = await fetch("/api/xnm/raw", { method: "POST", headers, body: "AAAA" });
    return { status: r.status, body: (await r.text()).slice(0, 120) };
  } catch (e) {
    return { err: String(e) };
  }
});
console.log("via reverse proxy:", JSON.stringify(out));
await browser.close();
