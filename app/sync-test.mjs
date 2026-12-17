import { spawn, execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
const tmp = mkdtempSync("../tools/sync-test-");
const base = process.env.APP_URL || "http://127.0.0.1:5173";
const env = {
  ...process.env,
  XNM_DB: tmp + "/test.db",
  PORT: "5196",
  XNM_ORIGINS: base,
};
const run = (...args) =>
  execFileSync(process.execPath, ["../sync/server.mjs", ...args], {
    env,
    encoding: "utf8",
  }).trim();
const a = run("account", "林"),
  b = run("account", "蓝");
run("announce", "通知测试");
const service = spawn(process.execPath, ["../sync/server.mjs"], { env });
const host = "http://127.0.0.1:5196";
let browser;
try {
  await once(service.stdout, "data");
  const send = async (token, op, props = {}) => {
    const res = await fetch(host + "/v1", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ op, ...props }),
    });
    return res.json();
  };
  assert((await send("0".repeat(64), "me")).error);
  assert.equal(
    (await send(a, "read", { room: "announcements" })).rows[0].body,
    "通知测试",
  );
  await send(a, "upload", { data: { stars: ["sintel"] } });
  assert.deepEqual((await send(a, "restore")).data.stars, ["sintel"]);
  assert.equal((await send(b, "restore")).data, null);
  await send(a, "watch", { id: "abcdefgh" });
  assert.equal(
    (await send(b, "views", { day: "2000-01-01" })).scores.abcdefgh,
    1,
  );
  browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage();
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => console.log(e.message));
  await p.goto(base);
  await p.getByRole("menuitem", { name: "我的" }).click();
  await p.getByText("设置与同步").click();
  await p.getByLabel("服务地址").fill(host);
  await p.locator("input[type=password]").fill(a);
  await p.getByRole("button", { name: "连接同步服务" }).click();
  await p.getByRole("tab", { name: "留言求片" }).click();
  await p.getByPlaceholder("片名、年份和需求").fill("同步测试");
  await p.getByRole("button", { name: "发布" }).click();
  await p.getByText("同步测试", { exact: true }).waitFor();
  assert.equal(
    (await send(b, "read", { room: "requests" })).rows[0].body,
    "同步测试",
  );
  console.log(
    "PASS account isolation, messages, requests, shared views and backup",
  );
} finally {
  service.kill();
  await browser?.close();
  rmSync(tmp, { recursive: true, force: true });
}
