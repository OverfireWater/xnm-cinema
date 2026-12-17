import phonetic from "./phonetic.json" with { type: "json" };
const normalize = (value) =>
  String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s·.，,：:《》【】\[\]（）()_-]+/g, "");
const aliases = new Map([
  [
    "仙逆",
    [
      "王林",
      "仙逆年番",
      "仙逆动漫",
      "仙逆国漫",
      "renegadeimmortal",
      "xianni",
      "xn",
    ],
  ],
  ["辛特尔", ["xinteer", "xte"]],
  ["钢铁之泪", ["gangtiezhilei", "gtzl"]],
  ["大雄兔", ["daxiongtu", "dxt"]],
]);
export function splitSearch(q) {
  const raw = normalize(q);
  const m =
    raw.match(
      /^(.+?)(?:第(\d{1,4})[话集期]?|(\d{1,4})[话集期]|(?:ep)(\d{1,4}))$/,
    ) || raw.match(/^(.+?\D)(\d{1,3})$/);
  return m
    ? { term: m[1], episode: Number(m[2] || m[3] || m[4]) }
    : { term: raw };
}
export function searchPrograms(rows, q) {
  const { term } = splitSearch(q),
    full = normalize(q);
  if (!term) return rows;
  return rows
    .map((item) => {
      const title = normalize(item.title),
        names = [
          title,
          normalize(item.en),
          ...(Object.hasOwnProperty.call(phonetic, item.title)
            ? phonetic[item.title]
            : []),
          ...(aliases.get(title) || []),
        ].map(normalize);
      const score =
        title === full
          ? 100
          : names.includes(full)
            ? 95
            : names.includes(term)
              ? 90
              : names.some((n) => n.startsWith(term))
                ? 75
                : names.some((n) => n.includes(term))
                  ? 65
                  : [item.genre, item.provider, item.year].some((x) =>
                        normalize(x).includes(term),
                      )
                    ? 40
                    : 0;
      return { item, score: score + (score && !item.link ? 1 : 0) };
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}
