"""从原版运行内存重建《仙逆》(2023) 的完整 171 集双线路数据。

输入: tools/memdump/dump.bin（原版 App 打开《仙逆》详情后，从 Dart 堆提取的内存镜像）。
内存中每个分集标签（UTF-16LE 第N集）后紧跟对应的 m3u8 地址；按 CDN 域名区分 lzm3u8/ffm3u8 两个源。
"""
import collections, json, re
from pathlib import Path

b = Path('tools/memdump/dump.bin').read_bytes()
sources = collections.defaultdict(dict)
for m in re.finditer(rb'\x2c\x7b(?:[0-9]\x00){1,4}\xc6\x96', b):
    n = int(m.group().decode('utf-16le')[1:-1])
    mu = re.search(rb'https?://[\x21-\x7e]+?\.m3u8', b[m.start():m.start() + 500])
    if mu:
        url = mu.group().decode()
        host = url.split('/')[2]
        sources['ffzy' if 'ffzy' in host else 'lz'].setdefault(n, url)
assert len(sources['lz']) == 171 and len(sources['ffzy']) == 171, '分集不完整，请重新打开详情页并提取内存'
episodes = []
for n in range(1, 172):
    episodes.append({
        'name': f'第{n:02d}集',
        'url': sources['lz'][n],
        'sources': [
            {'url': sources['lz'][n], 'name': '小柠檬线路1'},
            {'url': sources['ffzy'][n], 'name': '小柠檬线路2'},
        ],
    })
obj = {
    'id': 'xianni-2023', 'title': '仙逆', 'genre': '动漫', 'year': 2023,
    'area': '中国大陆', 'lang': '普通话', 'status': '更新至171集', 'provider': '小柠檬',
    'desc': '顺为凡，逆则仙。乡村少年王林踏入修仙之路，在残酷的修真世界中逆天改命。',
    'art': '/posters/xianni.webp', 'episodes': episodes,
}
Path('app/src/xianni.json').write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n')
print('wrote', len(episodes), 'episodes, 2 sources each')
