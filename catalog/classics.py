import concurrent.futures
import hashlib
import json
import re
import subprocess
import urllib.parse
from pathlib import Path

from bs4 import BeautifulSoup

s = BeautifulSoup(Path("tools/commons.data").read_text(), "html.parser")
titles = [
    "十字街头",
    "红楼梦",
    "联华交响曲",
    "一剪梅",
    "少奶奶的扇子",
    "一贯害人道",
    "三毛流浪记",
    "冰山上的来客",
    "劳工之爱情",
    "半夜鸡叫",
    "南征北战",
    "地道战",
    "地雷战",
    "夜半歌声",
    "小猫钓鱼",
    "小蝌蚪找妈妈",
    "新旧上海",
    "桃李劫",
    "瓮中捉鳖",
    "秘密图纸",
    "自由天地",
    "迷途的羔羊",
    "魔术师的奇遇",
]
vs = [
    v
    for v in s.select("video")
    if int(v["data-durationhint"]) >= 390 and not v["data-mwtitle"].startswith("1937-")
]
assert len(vs) == len(titles)


def run(pair):
    t, v = pair
    label = v["data-mwtitle"]
    year = (re.findall(r"19\d\d", label) or [""])[0]
    did = "film" + hashlib.sha256(label.encode()).hexdigest()[:12]
    duration = int(v["data-durationhint"])
    genre = (
        "儿童" if t in ["小猫钓鱼", "小蝌蚪找妈妈", "半夜鸡叫", "瓮中捉鳖"] else "电影"
    )
    sources = []
    for src in reversed(v.select("source")):
        u = src["src"]
        if not u.endswith("webm"):
            continue
        r = subprocess.run(
            [
                "curl",
                "-L",
                "--max-time",
                "12",
                "-r",
                "0-31",
                "--retry",
                "1",
                "-s",
                "-o",
                "/dev/null",
                "-w",
                "%{http_code} %{content_type}",
                u,
            ],
            capture_output=True,
            check=False,
        )
        if r.stdout.startswith(b"206 video"):
            sources.append({"url": u, "name": re.search(r"(\d+p)\.", u)[1]})
    print(t, len(sources), flush=True)
    if not sources:
        return
    return {
        "id": did,
        "title": t,
        "genre": genre,
        "year": year,
        "status": f"{duration // 60} 分钟",
        "desc": f"中国经典影片《{t}》。片源及许可信息详见 Wikimedia Commons 的 {label} 文件页面。",
        "reference": "https://commons.wikimedia.org/wiki/File:"
        + urllib.parse.quote(label),
        "episodes": [{"name": "正片", "url": sources[0]["url"], "sources": sources}],
        "art": "/posters/" + did + ".webp",
    }


with concurrent.futures.ThreadPoolExecutor(2) as pool:
    out = list(filter(None, pool.map(run, zip(titles, vs))))
Path("tools/films.json").write_text(json.dumps(out, ensure_ascii=False, indent=2))
