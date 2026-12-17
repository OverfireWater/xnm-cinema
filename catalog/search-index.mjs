import { createRequire } from "node:module";
import fs from "node:fs";
const { pinyin } = createRequire(import.meta.url)(
  "../tools/search/node_modules/pinyin-pro",
);
const read = (f) => JSON.parse(fs.readFileSync("app/src/" + f + ".json"));
const dict = {};
for (const row of ["programs", "classics", "documentaries"].flatMap(read)) {
  const words = pinyin(row.title, { toneType: "none", type: "array" });
  dict[row.title] = [words.join(""), words.map((s) => s[0]).join("")];
}
dict["仙逆"] = [pinyin("仙逆", { toneType: "none" }), "xn"];
fs.writeFileSync("app/src/phonetic.json", JSON.stringify(dict, null, 2) + "\n");
