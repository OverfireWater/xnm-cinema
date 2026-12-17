"""Refresh the public listings snapshot from the same channel pages as the bundled edition."""

import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

cache = Path("tools/shelf")
cache.mkdir(parents=True, exist_ok=True)
Path("app/public/posters").mkdir(exist_ok=True)
links = {
    "drama": "https://movie.douban.com/j/search_subjects?type=tv&tag="
    + quote("国产剧")
    + "&page_limit=60&page_start=0",
    **{
        name: "https://www.youku.com/channel/" + slug
        for name, slug in [
            ("moviesyk", "webmovie"),
            ("yktv", "webtv"),
            ("ykcomic", "webcomic"),
            ("ykkids", "webchild"),
            ("ykshow", "webvariety"),
        ]
    },
    **{
        name: f"https://api.bilibili.com/pgc/web/rank/list?day=3&season_type={n}"
        for name, n in [("bili", 4), ("b2", 2), ("b3", 3), ("b5", 5)]
    },
}


def fetch(it):
    k, url = it
    subprocess.run(
        [
            "curl",
            "-fsSL",
            "--retry",
            "2",
            "--max-time",
            "30",
            "-A",
            "Mozilla/5.0",
            url,
            "-o",
            str(cache / k),
        ],
        check=True,
    )


with ThreadPoolExecutor(4) as pool:
    list(pool.map(fetch, links.items()))
subprocess.run([sys.executable, "catalog/collect.py"], check=True)
