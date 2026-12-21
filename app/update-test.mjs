// node app/update-test.mjs — independent production builds, local media, simulated native bridge.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { build, preview } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const temp = await mkdtemp(join(tmpdir(), "qingju-update-"));
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});

function injectBridge(initial) {
  window.calls = [];
  const data = (window.snapshot = {
    state: "idle",
    auto: true,
    current: "2.4.2",
    latest: "",
    notes: "",
    size: 0,
    received: 0,
    speed: 0,
    method: "完整包更新",
    error: "",
    message: "",
    ...initial,
  });
  window.qingjuUpdate = async (...args) => {
    if (args.length !== 1 || typeof args[0] !== "string") throw Error("Expected one string");
    const [action] = args;
    window.calls.push(action);
    if (action === "ready" && data.auto && !data.message) data.state = "checking";
    if (action === "check")
      Object.assign(data, { state: "checking", latest: "", message: "", error: "" });
    if (action === "auto-on" || action === "auto-off") data.auto = action === "auto-on";
    if (action === "start")
      Object.assign(data, { state: "downloading", error: "", received: 2 ** 20, speed: 524288 });
    if (action === "cancel") Object.assign(data, { state: "cancelled", message: "" });
    return { ...data };
  };
}

async function desktopTest(page, platform) {
  const entry = page.locator(".xnm-side-version");
  const modal = page.getByRole("dialog");
  const button = (name) => modal.getByRole("button", { name, exact: true });
  const title = (name) => modal.locator(".ant-modal-title").getByText(name).waitFor();
  const change = (patch) => page.evaluate((patch) => Object.assign(window.snapshot, patch), patch);
  const available = {
    state: "available",
    latest: "2.4.3",
    notes: "修复播放问题\n优化搜索",
    size: 4 * 2 ** 20,
  };
  await entry.waitFor();
  assert.match(await entry.innerText(), platform === "linux" ? /v2\.4\.7/ : /v2\.4\.8/);
  // Deliberately inject after DOMContentLoaded, React mount and a missed poll.
  await page.waitForTimeout(600);
  await page.evaluate(injectBridge);
  await page.waitForFunction(() => window.calls.includes("status"));
  assert.deepEqual(await page.evaluate(() => calls.filter((x) => x !== "status")), ["ready"]);
  assert(await modal.isHidden());
  const pausedAt = await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    return calls.length;
  });
  await page.waitForTimeout(1150);
  assert.equal(await page.evaluate(() => calls.length), pausedAt);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction((count) => calls.length > count, pausedAt, { timeout: 1000 });
  await change(available);
  await title("发现新版本");
  const text = await modal.innerText();
  for (const item of [
    "当前版本",
    "v2.4.2",
    "最新版本",
    "v2.4.3",
    "4 MB",
    "完整包",
    "修复播放问题",
    "优化搜索",
  ]) {
    assert(text.includes(item), item);
  }
  await button("重新检查").click();
  await title("正在检查");
  await change(available);
  await title("发现新版本");
  const toggle = modal.getByRole("switch", { name: "启动时自动检查更新" });
  await toggle.click();
  await page.waitForFunction(() => !snapshot.auto);
  await toggle.click();
  await page.waitForFunction(() => snapshot.auto);
  await button("下载并安装").click();
  await title("正在下载更新");
  for (const item of ["25%", "512 KB/s", "剩余 3 MB"])
    assert((await modal.innerText()).includes(item), item);
  await button("后台下载").click();
  await modal.waitFor({ state: "hidden" });
  await change({ received: 2 * 2 ** 20, message: "正在准备旧版恢复包" });
  await entry.getByText("50%").waitFor();
  assert(await modal.isHidden());
  await entry.click();
  await modal.getByText("正在准备旧版恢复包").waitFor();
  await button("取消更新").click();
  await title("更新已取消");
  await button("重试").click();
  await title("正在下载更新");
  await change({ state: "error", error: "下载失败" });
  await modal.getByText("下载失败").waitFor();
  await button("重试").click();
  await title("正在下载更新");
  await change({ state: "verifying" });
  await title("正在校验");
  await change({ state: "installing" });
  await title("正在安装");
  assert(await button("取消更新").isHidden());
  assert(await toggle.isDisabled());
  await page.keyboard.press("Escape");
  await page.mouse.click(20, 60);
  assert(await modal.isVisible());
  assert.deepEqual(await page.evaluate(() => calls.filter((x) => x !== "status")), [
    "ready",
    "check",
    "auto-off",
    "auto-on",
    "start",
    "cancel",
    "start",
    "start",
  ]);
  console.log(`PASS ${platform} 启动检查、隐藏降频、版本信息、开关、后台进度、取消、重试、安装锁定`);

  await page.reload();
  await entry.waitFor();
  await page.evaluate(injectBridge, { auto: false, message: "已恢复上一个版本" });
  await modal.getByText("已恢复上一个版本").waitFor();
  assert.equal(await toggle.isChecked(), false);
  await button("检查更新").click();
  await title("正在检查");
  await change({ state: "error", error: "检查失败", message: "" });
  await modal.getByText("检查失败").waitFor();
  await button("重新检查").click();
  await title("正在检查");
  await change({ state: "current" });
  await title("已是最新版本");
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  await page.getByText("观看历史", { exact: true }).click();
  await page.getByRole("button", { name: "继续观看" }).click();
  await page.waitForFunction(() => document.querySelector(".xp video")?.currentTime > 0.2);
  await change(available);
  await entry.getByText("有新版本").waitFor();
  assert(await modal.isHidden());
  assert(await page.locator(".xp video").evaluate((video) => !video.paused));
  await page.locator(".xp").hover();
  await page.locator(".xp").getByRole("button", { name: "返回", exact: true }).click();
  await title("发现新版本");
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  await page.waitForTimeout(1100);
  assert(await modal.isHidden());
  assert.deepEqual(await page.evaluate(() => calls.filter((x) => x !== "status")), [
    "ready",
    "check",
    "check",
  ]);
  console.log(`PASS ${platform} 恢复结果、手动检查、播放时延后提醒、关闭后不重复弹窗`);
}

// 回归「检查更新卡死」：桥挂起、宿主长期 checking、轮询与手动操作并发。
async function robustnessTest(page, platform) {
  const entry = page.locator(".xnm-side-version");
  const modal = page.getByRole("dialog");
  const button = (name) => modal.getByRole("button", { name, exact: true });
  const title = (name) => modal.locator(".ant-modal-title").getByText(name).waitFor();
  await page.reload();
  await entry.waitFor();
  await page.evaluate(() => {
    window.qingjuUpdateTimeouts = { check: 500, other: 800 };
    window.snapshot = {
      state: "idle",
      auto: true,
      current: "2.4.2",
      latest: "",
      notes: "",
      size: 0,
      received: 0,
      speed: 0,
      method: "完整包更新",
      error: "",
      message: "",
    };
    window.calls = [];
    window.hang = true;
    window.qingjuUpdate = async (action) => {
      window.calls.push(action);
      if (action === "check") {
        if (window.hang) return new Promise(() => {});
        Object.assign(window.snapshot, {
          state: "available",
          latest: "2.4.3",
          notes: "增量更新",
          size: 3 * 2 ** 20,
        });
      }
      if (action === "cancel") Object.assign(window.snapshot, { state: "idle", message: "已取消本次检查" });
      return { ...window.snapshot };
    };
  });
  await page.waitForFunction(() => calls.includes("ready"));
  await entry.click();
  await button("检查更新").click();
  await modal.getByText("检查更新超时，请检查网络后重试").waitFor({ timeout: 4000 });
  assert(await button("检查更新").isEnabled(), "超时后按钮必须恢复可点击");
  const afterTimeout = await page.evaluate(() => calls.length);
  await page.waitForFunction((n) => calls.slice(n).includes("status"), afterTimeout, { timeout: 4000 });
  console.log(`PASS ${platform} 桥挂起时按时超时并恢复轮询`);
  await page.evaluate(() => {
    window.hang = false;
  });
  await button("检查更新").click();
  await title("发现新版本");
  assert((await modal.innerText()).includes("v2.4.3"));
  console.log(`PASS ${platform} 超时失败后可直接重试成功`);

  // 宿主仍停在 checking：按钮不再锁定，可重新检查或停止。
  await page.evaluate(() => {
    window.snapshot = {
      state: "checking",
      auto: true,
      current: "2.4.2",
      latest: "",
      notes: "",
      size: 0,
      received: 0,
      speed: 0,
      method: "完整包更新",
      error: "",
      message: "",
      elapsed_ms: 1500,
    };
    window.calls = [];
    window.qingjuUpdate = async (action) => {
      window.calls.push(action);
      if (action === "check") window.snapshot = { ...window.snapshot, state: "checking", elapsed_ms: 0 };
      if (action === "cancel") window.snapshot = { ...window.snapshot, state: "idle", message: "已取消本次检查" };
      return { ...window.snapshot };
    };
  });
  await button("重新检查").click();
  await title("正在检查");
  await modal.getByText(/已等待 \d+ 秒/).waitFor();
  const stop = button("停止检查");
  const again = button("重新检查");
  assert(await stop.isEnabled(), "检查中必须可以停止");
  assert(await again.isEnabled(), "检查中必须可以重新检查");
  await again.click();
  await page.waitForFunction(() => calls.filter((x) => x === "check").length === 2);
  await stop.click();
  await title("版本更新");
  await modal.getByText("已取消本次检查").waitFor();
  console.log(`PASS ${platform} 宿主长期 checking 时仍可重新检查与停止`);

  // 轮询在途时点击手动检查，不应互相阻塞。
  await page.evaluate(() => {
    window.snapshot = { ...snapshot, state: "idle", message: "", elapsed_ms: 0 };
    window.calls = [];
    window.qingjuUpdate = async (action) => {
      window.calls.push(action);
      if (action === "status") await new Promise((r) => setTimeout(r, 350));
      if (action === "check") Object.assign(window.snapshot, { state: "current", message: "" });
      return { ...window.snapshot };
    };
  });
  await page.waitForFunction(() => calls.includes("status"));
  await button("检查更新").click();
  await title("已是最新版本");
  await page.waitForFunction(() => calls.filter((x) => x === "status").length >= 2, null, { timeout: 4000 });
  console.log(`PASS ${platform} 轮询在途时手动检查立即生效且轮询继续`);
}

async function run(platform) {
  const desktop = platform === "windows" || platform === "linux";
  const outDir = join(temp, platform);
  const config = {
    root,
    logLevel: "error",
    build: { outDir },
    define: {
      "import.meta.env.VITE_QINGJU_PLATFORM": JSON.stringify(platform === "web" ? "" : platform),
      "import.meta.env.VITE_QINGJU_DEB_VERSION": JSON.stringify(platform === "linux" ? "2.4.7-1" : ""),
      "import.meta.env.VITE_QINGJU_DESKTOP_VERSION": JSON.stringify(
        platform === "windows" ? "2.4.8" : "",
      ),
    },
  };
  const { output } = await build(config);
  const updates = output.filter(
    (chunk) => chunk.type === "chunk" && chunk.code.includes("qingjuUpdate"),
  );
  assert.equal(updates.length, desktop ? 1 : 0);
  if (desktop) assert(updates[0].isDynamicEntry);
  else assert(!output.some((file) => file.fileName.includes("DesktopUpdate")));
  const server = await preview({ ...config, preview: { host: "127.0.0.1", port: 43186 } });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  try {
    await page.addInitScript(() =>
      localStorage.setItem(
        "xnm.v1.history",
        JSON.stringify({
          sintel: { title: "辛特尔", index: 0, date: Date.now(), time: 0 },
        }),
      ),
    );
    if (!desktop) await page.addInitScript(injectBridge);
    await page.goto(server.resolvedUrls.local[0] + "?tab=me");
    if (desktop) {
      await desktopTest(page, platform);
      await robustnessTest(page, platform);
    }
    else {
      await page.locator(".xnm-side-version").click();
      await page.getByText("当前版本", { exact: true }).waitFor();
      assert.equal(await page.getByRole("switch").count(), 0);
      assert.deepEqual(await page.evaluate(() => calls), []);
      console.log(`PASS ${platform} 保留原静态面板，未包含或调用桌面更新模块`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    await server.close();
  }
}

try {
  for (const platform of ["windows", "linux", "web", "android"]) await run(platform);
} finally {
  await browser.close();
  await rm(temp, { recursive: true, force: true });
}
