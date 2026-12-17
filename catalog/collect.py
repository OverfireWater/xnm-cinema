import collections
import concurrent.futures
import hashlib
import json
import re
import subprocess
import urllib.parse
from pathlib import Path

cache = Path("tools/shelf")
posters = Path("app/public/posters")
rows = []
titles = set()


def add(title, genre, img, link, provider, status="", desc=""):
    if (
        not title
        or not img
        or not link.startswith(
            (
                "https://www.bilibili.com/bangumi/play/",
                "https://v.youku.com/video?s=",
                "https://v.qq.com/x/cover/",
                "https://so.iqiyi.com/so/q_",
            )
        )
    ):
        return
    title = title.strip()
    k = re.sub(r"\s", "", title)
    if k in titles:
        return
    titles.add(k)
    rows.append(
        {
            "id": "tv" + hashlib.sha256(link.encode()).hexdigest()[:14],
            "title": title,
            "genre": genre,
            "img": img.replace("http://", "https://"),
            "link": link,
            "provider": provider,
            "status": str(status or "")[:15],
            "desc": str(desc or "")[:250],
        }
    )


def yk(name):
    s = (cache / name).read_text()
    return [
        c
        for m in json.JSONDecoder().raw_decode(
            s[s.find('{"pageMap":') :].replace(":undefined", ":null")
        )[0]["moduleList"]
        for c in m["components"]
        if c["typeName"].endswith(("V_SCROLL_COMPONENT", "LUNBO_V2"))
    ]


first = json.loads((cache / "drama").read_text())["subjects"]
for n, link, provider in [
    (0, "https://so.iqiyi.com/so/q_" + urllib.parse.quote("云初令"), "爱奇艺搜索"),
    (1, "https://v.qq.com/x/cover/mzc00200twnytas.html", "腾讯视频"),
    (5, "https://v.youku.com/video?s=dcaa495078654e40b194", "优酷"),
]:
    title = {0: "云初令", 1: "此刻的生活", 5: "疾风劲草"}[n]
    x = next((v for v in first if v["title"] == title), {})
    add(
        title,
        "连续剧",
        x.get("cover", "local"),
        link,
        provider,
        x.get("episodes_info", ""),
    )
for name, genre in [
    ("yktv", "连续剧"),
    ("moviesyk", "电影"),
    ("ykcomic", "动漫"),
    ("ykkids", "儿童"),
    ("ykshow", "综艺"),
]:
    cards = yk(name)
    if genre == "综艺":
        cards = [
            c
            for c in cards
            if any(
                "奔跑吧" in str(v.get("title")) or "极限挑战" in str(v.get("title"))
                for v in c["itemList"]
            )
        ]
    if genre == "儿童":
        cards = cards[:7]
    for c in cards:
        for x in c["itemList"]:
            if (
                x.get("action_type") != "JUMP_TO_SHOW"
                or not x.get("action_value")
                or x.get("lbTexts") == "敬请期待"
            ):
                continue
            add(
                x.get("title"),
                genre,
                x.get("img"),
                "https://v.youku.com/video?s=" + str(x["action_value"]),
                "优酷",
                x.get("lbTexts"),
                x.get("desc"),
            )
for name, genre in [
    ("b5", "连续剧"),
    ("b2", "电影"),
    ("bili", "动漫"),
    ("b3", "纪录片"),
]:
    for x in json.loads((cache / name).read_text())["result"]["list"]:
        add(
            x["title"],
            genre,
            x["cover"],
            x["url"].replace("http://", "https://"),
            "哔哩哔哩",
            x["new_ep"].get("index_show"),
        )


def cover(row):
    target = posters / (row["id"] + ".webp")
    url = row.pop("img")
    row["art"] = "/posters/" + target.name
    if row["title"] in ["云初令", "此刻的生活", "疾风劲草"]:
        x = {"云初令": 30, "此刻的生活": 253, "疾风劲草": 476}[row["title"]]
        subprocess.run(
            [
                "magick",
                "analysis/original.png",
                "-crop",
                f"213x252+{x}+718",
                "+repage",
                "-quality",
                "92",
                str(target),
            ],
            check=True,
        )
        return row
    if target.exists():
        return row
    r = subprocess.run(
        ["curl", "-fsSL", "--max-time", "14", "--retry", "1", "-A", "Mozilla/5.0", url],
        capture_output=True,
        check=False,
    )
    if (
        r.returncode == 0
        and subprocess.run(
            [
                "magick",
                "-",
                "-thumbnail",
                "300x414^",
                "-gravity",
                "center",
                "-extent",
                "300x414",
                "-quality",
                "79",
                str(target),
            ],
            input=r.stdout,
            capture_output=True,
            check=False,
        ).returncode
        == 0
    ):
        return row
    print("skip", row["title"], flush=True)


print(len(rows), collections.Counter(x["genre"] for x in rows), flush=True)
with concurrent.futures.ThreadPoolExecutor(6) as pool:
    out = list(filter(None, pool.map(cover, rows)))
print(
    len(out),
    collections.Counter(x["genre"] for x in out),
    [(x["title"], x["provider"]) for x in out[:12]],
)
assert len(out) > 200 and len(out) == len({row["id"] for row in out}), (
    "Unexpected channel format or duplicates"
)
Path("app/src/programs.json").write_text(
    json.dumps(out, ensure_ascii=False, indent=2) + "\n"
)
