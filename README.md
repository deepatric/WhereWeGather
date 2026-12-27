# 在哪聚 · Where We Gather

[直接体验](https://deepatric.github.io/WhereWeGather/)　·　[南京四人局示例方案书](https://deepatric.github.io/WhereWeGather/nanjing.html)　·　[手机布局](docs/mobile.png)

<img src="docs/experience.png" width="132" align="right" alt="扫码在手机体验在哪聚" />

四个朋友从仙林大学城、鼓楼、河西、夫子庙出发，哪一站见面对大家最公平？在哪聚把 2 至 6 个人的耗时、换乘、偏好和周边场地放在同一张图上，帮助组织者比较方案。确定集合点后，朋友可以从群聊里的链接或离线 HTML 查看自己的通勤时间，并在高德地图打开目的地。

![在哪聚南京四人局桌面演示](docs/desktop.png)

## 一分钟体验

1. 打开网页即进入南京周末四人局，点击「演示场景」可以随时恢复。地图的「汇聚示意」为了看清每个人，对各点做了排布。切到「通勤路径」可按地理坐标看站间连线。
2. 点击成员头像换昵称和表情，编辑地名或点旁边的彩色定位图标在图上选点。每个人可单独选择公交、驾车、骑行或步行。手机从地图下方的「成员与偏好」进入编辑。
3. 点击「开始计算」。公平优先时预设结果为新街口，四位成员分别花 37、17、27、20 分钟，公平指数为 90。改选「总耗时短」后第一名变为大行宫。点击地图下方的候选卡片，再点击公平指数或「通勤明细」比较差异。
4. 切换场景查看附近去处。「步行圈」展示 10 分钟的估算范围，编号和场地卡片对应。点击示例优惠可演示领券，右上角的「商业透视」展示各环节假设和测算。
5. 「生成聚会方案书」可先预览再下载单文件。右上角「分享」支持二维码、复制链接，在支持 Web Share 的浏览器中还提供系统分享菜单。微信群、QQ 群可转发链接或扫码。实际可选的应用、唤端和下载能力取决于系统与内置浏览器。没有配置微信或 QQ 的平台级 SDK。

## 运行与部署

使用 Node.js 22.12+ 或 24，默认不需要任何账号或密钥。

```sh
npm ci
npm run dev -- --port 5179
```

访问 [http://localhost:5179/](http://localhost:5179/)。另开终端运行测试。

```sh
npm test
npm run build
npx playwright install chromium
npm run smoke
node scripts/provider-smoke.mjs
```

- 单元测试覆盖评分、交通方案、商户围栏、步行等时圈估计、报告转义、分享编解码和第三方接口适配。浏览器测试默认连接本机 5179 端口，可用环境变量 `TEST_URL` 或 `CHROME_PATH` 指定站点或浏览器可执行文件。第二个浏览器脚本拦截第三方网络请求，以模拟数据检查前端契约与故障回退。
- GitHub Pages 在仓库的 Settings → Pages 中选择 GitHub Actions，推送到 main 后 [.github/workflows/pages.yml](.github/workflows/pages.yml) 会在测试和构建通过后发布 dist。Vite 使用相对资源路径，支持仓库子目录。
- Vercel 或 Netlify 选择 Vite，构建命令为 `npm run build`，输出目录为 `dist`。静态站点只使用 URL 片段分享，部署时无需配置路由重写。

## 项目结构

| 目录 | 功能 |
| --- | --- |
| [src/App.tsx](src/App.tsx) | 协调成员编辑、地图、异步候选计算、切换和报告快照 |
| [src/components](src/components) | 成员表单、地图底图与交互、场地、商业透视、设置和分享 |
| [src/services](src/services) | 按需加载高德 SDK、检索与路径规划、OpenAI 兼容协议和 Gemini 接口 |
| [src/engine](src/engine) | 多目标评分、距离、排序、地铁图、步行可达范围与三句式规则解读 |
| [src/data](src/data) | 南京局部矢量图、站点、场地和示例优惠 |
| [src/report](src/report) | 不依赖网络的 HTML、内联二维码和分享链接 |
| [tests](tests) 与 [scripts](scripts) | 模型验证、导出检查、浏览器测试和底图再生成 |

## 形式 B 高德能力对照

| 能力 | 代码 | 使用位置 |
| --- | --- | --- |
| [地图 JS API 2.0](https://lbs.amap.com/api/javascript-api-v2/getting-started) | [amapClient.ts](src/services/amapClient.ts) 与 [MapStage.tsx](src/components/MapStage.tsx) | AMap.Map、Marker、Polyline、Circle、Polygon、setFitView 和 setZoomAndCenter |
| [输入提示与地点搜索](https://lbs.amap.com/api/javascript-api-v2/guide/services/autocomplete) | [amap.ts](src/services/amap.ts) | AutoComplete 联想，PlaceSearch 检索地铁站、购物中心和 800 米内场地 |
| [地理编码与逆编码](https://lbs.amap.com/api/javascript-api-v2/guide/services/geocoder) | [amap.ts](src/services/amap.ts) | Geocoder 解析文本地址和地图点击坐标 |
| [路径规划](https://lbs.amap.com/api/javascript-api-v2/tutorails/car-dir) | [amapRoutes.ts](src/services/amapRoutes.ts) | Transfer、Driving、Riding、Walking，规范化时长、距离、轨迹和上车次数 |
| [URI 单点标注](https://lbs.amap.com/api/uri-api/guide/mobile-web/point/) | [template.ts](src/report/template.ts) | 集合点和场地链接使用 GCJ-02 坐标与 callnative=1，交由高德打开地点并继续导航 |
| [URI 路径规划](https://lbs.amap.com/api/uri-api/guide/travel/route) | [template.ts](src/report/template.ts) | 通勤明细可从该成员的起点规划路线。手机打开报告时点击出行方式，由高德从当前位置规划路线，不在报告内写入出发坐标 |

点击「API 设置」，填写[高德控制台](https://console.amap.com/dev/key/app)的 Web 端 JS API Key、配套 Security JS Code 和同城名称。保存后尝试实时计算。非南京城市需要先填写当地出发地点。域名白名单应包括实际测试域名。无有效配置时仍能使用南京演示；实时模式计算失败时界面提示原因，不把模拟时间混入真实候选。高德 SDK 为单例，修改已经加载的 Key 会刷新页面。

页面不内置公共 Key。设置保存在当前标签页的 sessionStorage，关闭标签页或点「清除设置」可移除。此方式面向个人测试，页面脚本仍可接触密钥。正式运营前请核实高德许可和额度，按[安全密钥指南](https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode)使用服务端代理，模型密钥同样应由受控服务管理。不要把任何长期密钥写进源码、前端环境变量或公开仓库。

## 怎样选出聚会点

1. 对出发地取城市尺度经纬度均值，先查 4 公里，数量不足时扩大到 12 公里，排除停车场、出入口等结果，对 600 米以内的候选去重。候选以距离、评分、检索顺序和附近设施密度初筛，最多五个。候选稀少时允许少于三个。
2. 对每个候选并发计算成员路线，对相同服务错峰调度。耗时以分钟计，距离以米计。一次上车且全程无需换车计 0 次换乘。缺失任一成员路线的候选不参与评选。
3. 设 μ 为平均分钟数，σ 为总体标准差，T 为最长耗时，K 为平均换乘次数。综合成本 B = 0.30μ + 0.25T + 0.45σ + 4K。每次换乘额外折合 4 分钟的体力成本。公平指数 = max(0, round(100 − B/5 − σ²/10))。系数是本项目的设计取值，未经实地调查校准。
4. 公平优先最小化最长与最短耗时差，总耗时优先最小化所有人的时间之和，平局时比较 B。人气优先最小化 0.5B + 100 − 热度。切换偏好不改变同一组路线的公平指数。
5. 周边以直线距离初筛，实时模式再用步行路径核验 800 米上限。综合值为 (1 − 步行距离/1600) × 热度 × 场景契合度，保留前三。场地不足时仅显示能核实的数量。10 分钟步行圈按 12 个方向采样约 650 米外的步行时间，线性估计可达距离，至少 9 个有效方向才绘制。它用于展示，场地入选以实际返回的路径距离为准。
6. 未开启大模型时根据实际指标生成三句话。选择 OpenAI 兼容接口或 Gemini 后，可覆盖完整端点 URL 和模型，接口须允许浏览器跨域请求。模型只接收集合点、方式、耗时、换乘和附近场地摘要，超时或数据格式错误会回退到本地规则。

## 演示与隐私边界

- 南京演示用地铁 1–4 号线的局部站点建图，同站跨线另计换乘，采用 Dijkstra 搜索。参考[高德南京地铁图](https://ditu.amap.com/ssr/subway/nanjing-3201)。耗时、候车、步行距离、场地名、示例点坐标、排行、客单价、合作券和商业漏斗均为演示数据，不能据此到店或核销。
- 实时检索仅使用公开 POI 字段，热度由可用评分和返回顺序估计。没有接入官方扫街榜名次、合作商家或真实发券系统。商业透视的成本与转化率是固定示例，优惠不参加排名。
- 分享链接压缩报告内容到 URL 片段，不上传到存储服务。片段没有加密，知道链接的人可以读到昵称、出发地名称、耗时和集合点等报告内容。链接排除出发地经纬度、详细地址字段和轨迹，但用户自行输入的地名也可能是详细地址。分享前请征得参与人同意。
- 离线 HTML 内联样式和导航二维码，无脚本、无外链资源。打开高德位置或导航需要联网。站点本身首次加载仍需网络。
- 底图使用 [OpenStreetMap 数据与许可说明](docs/map.md)。头像来自 [Microsoft Fluent Emoji](https://github.com/microsoft/fluentui-emoji)，保留 [MIT 授权](public/emoji/LICENSE)。场景图来自 [Unsplash](https://unsplash.com/license)，[图片来源](docs/photos.md)中的照片仅作场景示意。
