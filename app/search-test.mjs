import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { searchPrograms, splitSearch } from "./src/search.js";
const samples = [{ title: "仙逆" }];
for (const query of [
  "仙 逆",
  "《仙逆》",
  "仙逆第２集",
  "xian ni",
  "仙逆 120",
  "仙逆年番",
  "仙逆第3话",
])
  assert.equal(searchPrograms(samples, query).length, 1);
assert.equal(searchPrograms([], "仙逆").length, 0);
assert.equal(splitSearch("从轨道看地球2013").episode, undefined);
assert.equal(splitSearch("仙逆第２集").episode, 2);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage(),
    url = process.env.APP_URL || "http://127.0.0.1:5173";
  p.setDefaultTimeout(10000);
  await p.goto(url);
  const search = (q) => p.getByRole("searchbox").fill(q);
  await p.getByRole("tab", { name: "电影", exact: true }).click();
  await p.getByText("仅站内播放", { exact: true }).click();
  await search("此刻的生活");
  await p.getByRole("button", { name: "查看 此刻的生活" }).waitFor();
  await p.getByRole("menuitem", { name: "我的" }).click();
  await search("地 道 战");
  await p.getByRole("button", { name: "播放 地道战" }).waitFor();
  await search("仙逆");
  await p.getByRole("button", { name: "播放 仙逆", exact: true }).waitFor();
  await search("不存在的片名xyz");
  await p.getByText("暂无匹配节目").waitFor();
  await p.getByRole("button", { name: "添加", exact: true }).click();
  await p.locator('input[accept=".json,.m3u"]').setInputFiles({
    name: "test.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify([
        {
          title: "测试合集",
          episodes: [
            { name: "第01集", url: url + "/media/sintel.mp4" },
            { name: "第02集", url: url + "/media/bunny.mp4" },
          ],
        },
      ]),
    ),
  });
  await p.getByRole("button", { name: "播放 测试合集" }).waitFor();
  await search("测试合集第2集");
  await p.getByRole("button", { name: "播放 测试合集" }).click();
  await p.waitForFunction(() =>
    document.querySelector("video")?.src.endsWith("bunny.mp4"),
  );
  console.log(
    "PASS search across tabs, filter reset, absent title, imported episodes, pinyin, spacing and numbers",
  );
} finally {
  await browser.close();
}
