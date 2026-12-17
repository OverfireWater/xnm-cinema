import { chromium } from "../app/node_modules/playwright-core/index.mjs";
import fs from "node:fs";
const data = JSON.parse(fs.readFileSync("tools/films.json"));
const b = await chromium.launch({ channel: "chrome" });
let i = 0;
async function work() {
  while (i < data.length) {
    const row = data[i++];
    if (fs.existsSync("app/public" + row.art)) continue;
    const p = await b.newPage();
    try {
      await p.goto("http://127.0.0.1:5173/");
      const output = await p.evaluate(async (sources) => {
        for (let src of sources) {
          let v = document.createElement("video");
          v.muted = true;
          v.crossOrigin = "anonymous";
          v.src = src.url;
          const grab = async () => {
            await v.play();
            const canvas = document.createElement("canvas");
            canvas.width = 400;
            canvas.height = 300;
            const ctx = canvas.getContext("2d");
            for (let f of [0.06, 0.13, 0.22]) {
              v.currentTime = v.duration * f;
              await new Promise((resolve) => (v.onseeked = resolve));
              ctx.drawImage(v, 0, 0, 400, 300);
              const img = canvas.toDataURL("image/webp", 0.85);
              if (img.length > 5500) return img;
            }
            return canvas.toDataURL("image/webp", 0.85);
          };
          try {
            const data = await Promise.race([
              grab(),
              new Promise((_, rej) => setTimeout(rej, 22000)),
            ]);
            if (data) return data;
          } catch {
          } finally {
            v.pause();
            v.removeAttribute("src");
            v.load();
          }
        }
      }, row.episodes[0].sources);
      if (output) {
        fs.writeFileSync(
          "app/public" + row.art,
          Buffer.from(output.split(",")[1], "base64"),
        );
        console.log(row.title, "OK");
      } else console.log(row.title, "skip");
    } finally {
      await p.close();
    }
  }
}
try {
  await Promise.all([work(), work()]);
} finally {
  await b.close();
}

fs.writeFileSync(
  "app/src/classics.json",
  JSON.stringify(
    data.filter((x) => fs.existsSync("app/public" + x.art)),
    null,
    2,
  ) + "\n",
);
