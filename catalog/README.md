# 1.1 首页及片库

这是一份随包分发的公开目录快照。平台页面的实时更新、版权、登录和付费要求以各站显示为准。首屏分类与前三部剧按[原版截图](../analysis/original.png)排序，手册横幅与前三张海报取自该截图。其余剧照为对应平台的节目封面缩略图。移动端使用三列，桌面使用多列。页面仍由 Ant Design 组织。没有接入原版私有数据源。

| 入口 | 数量 | 具体用途 |
| --- | ---: | --- |
| 站内播放 | 36 | 23 部中文经典影片与动画、3 个 Blender 节目、8 个 NASA 节目、2 路直播。含预告片，不等于 36 部正片。 |
| [优酷](https://www.youku.com/channel/webtv) | 363 | 节目页 |
| [哔哩哔哩](https://www.bilibili.com/bangumi/) | 187 | 节目页 |
| [腾讯视频](https://v.qq.com/x/cover/mzc00200twnytas.html) | 1 | 《此刻的生活》节目页 |
| [爱奇艺搜索](https://so.iqiyi.com/so/q_%E4%BA%91%E5%88%9D%E4%BB%A4) | 1 | 《云初令》搜索入口，未验证具体正片 |

外部条目来自公开频道和节目榜单。前三项的集数参考[豆瓣电视剧](https://movie.douban.com/tv/)。外部节目按标题去重，版本不同可能同名。与站内影片分开计数。用户播放列表和导入节目另计。只抽查了部分平台落地页，未逐个确认播放。

## 更新方式

从项目根目录运行 `python3 catalog/refresh.py` 可更新外部片单和新增海报，需要 curl、Python 3 和 ImageMagick 7。先查看 Git 差异再运行 `bash package-all.sh` 发行。固定首页前三项为首屏参照。旧海报不自动删除。海报和节目链接分发前需核对对应素材的使用条件。

中文经典影片取自 [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:Films_of_China)。生成时使用 BeautifulSoup、curl 和 Chrome 实际加载并跳转视频取帧。每部至少有一条线路可读取到视频帧，未逐部看完。以下列出各自的媒体说明和许可页。若需重建，请先将该分类页存到 tools/commons.data，再运行 `python3 catalog/classics.py` 及 `node catalog/frames.mjs`，生成器与本次分类页顺序对应，源站变更需人工核对。

- [十字街头](https://commons.wikimedia.org/wiki/File:Crossroads_%281937%29.webm) · 102 分钟
- [红楼梦](https://commons.wikimedia.org/wiki/File:Dreamredchamber1944.ogv) · 124 分钟
- [联华交响曲](https://commons.wikimedia.org/wiki/File:Lianhua_Symphony_%281937%29.webm) · 102 分钟
- [一剪梅](https://commons.wikimedia.org/wiki/File:A_Spray_of_Plum_Blossoms_%281931%29.webm) · 114 分钟
- [少奶奶的扇子](https://commons.wikimedia.org/wiki/File:The_Young_Mistress%27_Fan.webm) · 97 分钟
- [一贯害人道](https://commons.wikimedia.org/wiki/File:%E4%B8%80%E8%B4%AF%E5%AE%B3%E4%BA%BA%E9%81%93_1952.webm) · 106 分钟
- [三毛流浪记](https://commons.wikimedia.org/wiki/File:%E4%B8%89%E6%AF%9B%E6%B5%81%E6%B5%AA%E8%A8%98_1949.webm) · 69 分钟
- [冰山上的来客](https://commons.wikimedia.org/wiki/File:%E5%86%B0%E5%B1%B1%E4%B8%8A%E7%9A%84%E6%9D%A5%E5%AE%A2_1963.webm) · 101 分钟
- [劳工之爱情](https://commons.wikimedia.org/wiki/File:%E5%8B%9E%E5%B7%A5%E4%B9%8B%E6%84%9B%E6%83%85_1922.webm) · 22 分钟
- [半夜鸡叫](https://commons.wikimedia.org/wiki/File:%E5%8D%8A%E5%A4%9C%E9%B8%A1%E5%8F%AB_1964.webm) · 16 分钟
- [南征北战](https://commons.wikimedia.org/wiki/File:%E5%8D%97%E5%BE%81%E5%8C%97%E6%88%98_1952.webm) · 122 分钟
- [地道战](https://commons.wikimedia.org/wiki/File:%E5%9C%B0%E9%81%93%E6%88%98_1965.webm) · 96 分钟
- [地雷战](https://commons.wikimedia.org/wiki/File:%E5%9C%B0%E9%9B%B7%E6%88%98_1962.webm) · 75 分钟
- [夜半歌声](https://commons.wikimedia.org/wiki/File:%E5%A4%9C%E5%8D%8A%E6%AD%8C%E8%81%B2_1937.webm) · 118 分钟
- [小猫钓鱼](https://commons.wikimedia.org/wiki/File:%E5%B0%8F%E7%8C%AB%E9%92%93%E9%B1%BC_1952.webm) · 14 分钟
- [小蝌蚪找妈妈](https://commons.wikimedia.org/wiki/File:%E5%B0%8F%E8%9D%8C%E8%9A%AA%E6%89%BE%E5%A6%88%E5%A6%88_1960.webm) · 14 分钟
- [新旧上海](https://commons.wikimedia.org/wiki/File:%E6%96%B0%E8%88%8A%E4%B8%8A%E6%B5%B7_1936.webm) · 101 分钟
- [桃李劫](https://commons.wikimedia.org/wiki/File:%E6%A1%83%E6%9D%8E%E5%8A%AB.webm) · 103 分钟
- [瓮中捉鳖](https://commons.wikimedia.org/wiki/File:%E7%93%AE%E4%B8%AD%E6%8D%89%E9%B3%96_Weng_Zhong_Zhuo_Bie.webm) · 6 分钟
- [秘密图纸](https://commons.wikimedia.org/wiki/File:%E7%A7%98%E5%AF%86%E5%9B%BE%E7%BA%B8_1965.webm) · 77 分钟
- [自由天地](https://commons.wikimedia.org/wiki/File:%E8%87%AA%E7%94%B1%E5%A4%A9%E5%9C%B0_1937.webm) · 98 分钟
- [迷途的羔羊](https://commons.wikimedia.org/wiki/File:%E8%BF%B7%E9%80%94%E7%9A%84%E7%BE%94%E7%BE%8A_1935.webm) · 63 分钟
- [魔术师的奇遇](https://commons.wikimedia.org/wiki/File:%E9%AD%94%E6%9C%AF%E5%B8%88%E7%9A%84%E5%A5%87%E9%81%87_1962.webm) · 47 分钟
