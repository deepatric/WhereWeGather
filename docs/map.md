# 地图与通勤路线

## 实时地图的显示层级

[MapStage.tsx](../src/components/MapStage.tsx) 使用高德 JS API 的浅灰底图。通勤视图保留水系、绿地等地理轮廓，放大不会自动打开路网。点「路网」后显示街道，放大到 15.5 级时再增加地点标注。地图选点时直接显示道路和地点，步行圈显示道路与编号场地，返回通勤视图沿用原来的开关状态。

成员和集合点的圆点固定在实际位置。首次点加号以集合点为中心放大。地图停稳后统一测量标签，布局时避开其他标签、地点、工具栏和路线，用短引线指向圆点。出发地移到侧栏下方或可见区域外时，收起对应标签并显示人数。点「看全图」恢复总览。

### 无 WebGL 的浏览器

高德 JS API 可能使用[不支持自定义样式的栅格地图](https://lbs.amap.com/faq/js-api/map-js-api/create-project/1060847223)。这时道路、地名已经画进瓦片，不能逐个关闭。[RasterPalette.tsx](../src/components/RasterPalette.tsx) 和 [map.css](../src/map.css) 只在底图瓦片上调整显示色彩，保留淡色水系与绿地，打开「路网」后恢复街道细节。个别地名可能留有浅色轮廓。高德署名、实时路线和成员标记独立显示。浏览器不支持 SVG 滤镜时，仍有 CSS 降饱和度与对比度处理。

[mapFit.ts](../src/engine/mapFit.ts) 根据两侧卡片的可见空间、标签宽度和路线范围计算地图视野。矢量地图可使用小数级别，栅格地图向下取整，防止最外侧的成员被面板遮住。切换聚会场景保留当前视野。排查时可用禁用 WebGL 的独立浏览器测试进程，在 1700×890、设备像素比 1.5 下切换「逛街出片」和「路网」，检查底图和出发地标签。无需修改用户的浏览器设置。

## 多人共线

[routeDrawing.ts](../src/components/routeDrawing.ts) 将高德分段轨迹转换到屏幕坐标，和沙盘的通勤视图共用 [lanes.ts](../src/engine/lanes.ts)。算法沿弧长采样，比较附近线段的位置和走向，为相近的平行轨迹分配间距，在每段的两端收回到原坐标。所有白色描边都在彩线下方。分段缺口保持断开。

高倍缩放时，密集采样集中在视口及其附近，屏外保留原路径折点。线条与标签复用投影结果，未变化的路径和样式不重复提交给地图。无法获取视口边界时使用完整路径计算。

并排显示只影响全员视图。小比例尺下相邻道路也可能被识别为共线，真正的交叉口和相同终点仍会相接。点成员卡片或高德地图的彩线可聚焦单人，使用原始轨迹并淡化其他路线。点「全部」或按 Esc 退出。路径耗时、公平指数、报告和导航坐标均不受偏移影响。

## 南京演示底图

[`map.json`](../src/data/map.json) 的路网、水系、绿地、街区和站点数据来自 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，使用 [Geofabrik 江苏省数据提取包](https://download.geofabrik.de/asia/china/jiangsu/) 加工。该衍生数据库以 [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 开放，完整数据随源码一同提供。复用时请保留署名和许可信息。

该文件只用于南京示意图。取原始经度 118.50–119.10、纬度 31.86–32.21 以内的局部数据，合并相邻线段及同类多边形，按区域密度简化几何并取整。绘图时以市中心附近地标作近似对齐。小路、岸线、隧道及立体交叉均有简化，画面不能作为导航依据。开启高德模式后，底图和路线分别由高德地图及路径规划服务提供。

## 更新数据

项目已经内置生成结果。日常开发和上线只需 Node.js。下面的 Python 步骤仅在手动更新数据时需要。

1. 下载 [江苏省最新 PBF](https://download.geofabrik.de/asia/china/jiangsu-latest.osm.pbf)，存到项目目录外。原始快照记录的复制时间为 `2026-12-26T21:21:21Z`，序号 `887`，源文件 SHA-256 为 `02cc0d62911b564a99021ef347bc848c096fa3fe429feefaec474d3f64ac2373`。在线文件滚动更新，新快照的道路、站点和文件哈希可能有变化。
2. 在项目根目录运行 [生成脚本](../scripts/build_map.py)。以下 PowerShell 示例假设下载文件保存在用户的 Downloads 目录，使用 Python 3.13。

```powershell
$venv = Join-Path $env:TEMP 'wwg-map-venv'
py -3.13 -m venv $venv
& "$venv/Scripts/python.exe" -m pip install osmium==4.4.0 shapely==2.1.2
& "$venv/Scripts/python.exe" scripts/build_map.py "$HOME/Downloads/jiangsu-latest.osm.pbf"
& "$venv/Scripts/python.exe" scripts/build_metro.py "$HOME/Downloads/jiangsu-latest.osm.pbf"
```

3. 脚本从 PBF 组装面与道路，裁剪、简化并校验必要图层后写入 `src/data/map.json`。传入 `--output` 可先写入另一份文件。运行 `npm run dev`，检查预设四人局、不同缩放级别和地图上的标注，确认后提交更新的 JSON。

## 文件格式

各图层共用平面坐标。横轴向东，纵轴向南。原始经纬度转平面坐标为 `x = round((lng - 118.50) × 10000)`、`y = round((32.21 - lat) × 10000 / 0.848)`。

| 字段 | 数据格式 |
| --- | --- |
| `block`、`campus`、`wood`、`park`、`water` | SVG 封闭路径，依次表示街区、校园和商业地块、林地、公园、水面。按奇偶规则填充 |
| `river`、`stream`、`rail` | SVG 折线，依次表示河道、溪流、铁路 |
| `local`、`third`、`second`、`main`、`exp`、`ramp` | SVG 折线，依次表示支路、次干道、干道、主干道、快速路、匝道 |
| `roads` | 供标注避让使用的路名候选数组。每项为 `[名称, x, y, 旋转角度, 近似长度, 道路等级]` |
| `metro` | 地铁站数组。每项为 `[站名, x, y]` |

前端 [BaseMap.tsx](../src/components/BaseMap.tsx) 将本地数据解析为 Canvas Path2D。平移时复用预绘的边缘区域，缩放结束后按设备像素比重绘，无需在线瓦片服务。

## 地铁轨迹

[metroPaths.json](../src/data/metroPaths.json) 与底图使用同一份江苏省数据提取包，来源为 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，衍生数据库使用 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 许可。[build_metro.py](../scripts/build_metro.py) 读取南京地铁 1–4 号线的 8 条上下行关系，保留各方向独立的钢轨几何。脚本排除站台，合并首尾相连的轨道，再用停靠节点在轨道上的实际位置截取相邻站区间。源数据不连通或端点不明确时，跳过该段并输出提示。

| 线路 | 沙盘收录范围 | 两个方向的 OSM 关系 ID |
| --- | --- | --- |
| 1 号线 | 百家湖至迈皋桥 | 1533791、11746005 |
| 2 号线 | 油坊桥至经天路 | 1529762、3413088 |
| 3 号线 | 南京南站至南京站 | 5454532、7885542 |
| 4 号线 | 龙江至金马路 | 9588280、9588281 |

文件的 `segments` 字段包含 134 个有向区间，键格式为 `线路号:起点站>终点站`，值为一串轨道坐标。沿用离线底图的局部对齐参数，对 OSM 经度加 0.0053、纬度减 0.0022，保留 6 位小数。这些点仅供沙盘绘图，可能与车站中心、出入口标记存在偏差。导航链接始终使用独立的高德地点坐标。

公交耗时仍按站间距离、接驳和换乘开销估算。选定路线后，仅将共用停靠点的同线路相邻轨迹合并为一段 `Route.paths`。换乘通道、站外接驳与缺失区间留空。沙盘未内置步行、骑行和驾车路网，这些方式仅估时。更新后运行 `npm test -- tests/engine.test.ts`，检查所有相邻站的双向轨迹与换乘分段。
