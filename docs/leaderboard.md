# 南京榜单样本与接入方式

应用附带 [43 家南京门店的公开资料样本](../src/data/nanjingListings.ts)，覆盖 10 个区。收录店名、分店、代表菜和来源链接，供用户按区域或口味找店。每条记录都可回到原榜或报道核对。没有复制原文点评、图片、综合分或优惠信息，也没有根据页面顺序推断名次。菜单和门店营业状态以到店前核实为准。

## 年份与来源

| 样本                   | 数量 | 年份含义与来源                                                                                                                                                                                                                                  |
| ---------------------- | ---: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 高德状元榜·美食        |   24 | [高德地图南京总榜](https://www.amap.com/ranking/nanjing)及下表各区页面标注的 2025 年度                                                                                                                                                          |
| 明丰渔歌·渔宴          |    1 | [2026 年高德扫街榜发布报道](https://finance.sina.com.cn/jjxw/2026-09-10/doc-inirinuw7753600.shtml)提到再次入选状元榜和酥皮烤鸭。行政区参照[江宁区官方榜单](https://www.amap.com/ranking/nanjing/food/320115)                                    |
| 李记清真馆（打钉巷店） |    1 | [南京发布](https://www.sina.cn/news/detail/5341919426906378.html)确认 2026 年“早餐王”和牛肉锅贴。[发布报道](https://finance.sina.com.cn/jjxw/2026-09-10/doc-inirinuw7753600.shtml)和[高德门店页](https://www.amap.com/place/B001906WDQ)核对分店 |
| 烟火小店               |   17 | [南京烟火小店](https://www.amap.com/ranking/nanjing/shop)未标榜单年度。`observed=true` 表示 2026 是查阅年份，仅作为当时可见的页面样本                                                                                                           |

### 高德公开分区页

| 区域     | 2025 高德状元榜                                          | 烟火小店                                                 |
| -------- | -------------------------------------------------------- | -------------------------------------------------------- |
| 秦淮区   | [美食](https://www.amap.com/ranking/nanjing/food/320104) | [小店](https://www.amap.com/ranking/nanjing/shop/320104) |
| 玄武区   | [美食](https://www.amap.com/ranking/nanjing/food/320102) | [小店](https://www.amap.com/ranking/nanjing/shop/320102) |
| 鼓楼区   | [美食](https://www.amap.com/ranking/nanjing/food/320106) | [小店](https://www.amap.com/ranking/nanjing/shop/320106) |
| 建邺区   | [美食](https://www.amap.com/ranking/nanjing/food/320105) | [小店](https://www.amap.com/ranking/nanjing/shop/320105) |
| 雨花台区 | [美食](https://www.amap.com/ranking/nanjing/food/320114) | [小店](https://www.amap.com/ranking/nanjing/shop/320114) |
| 江宁区   | [美食](https://www.amap.com/ranking/nanjing/food/320115) | [小店](https://www.amap.com/ranking/nanjing/shop/320115) |
| 浦口区   | [美食](https://www.amap.com/ranking/nanjing/food/320111) | [小店](https://www.amap.com/ranking/nanjing/shop/320111) |
| 栖霞区   | [美食](https://www.amap.com/ranking/nanjing/food/320113) | [小店](https://www.amap.com/ranking/nanjing/shop/320113) |
| 六合区   | 未采样                                                   | [小店](https://www.amap.com/ranking/nanjing/shop/320116) |
| 溧水区   | 未采样                                                   | [小店](https://www.amap.com/ranking/nanjing/shop/320117) |

### 位置与匹配

榜单页链接的门店详情有时使用新店名，例如[南京大牌档（夫子庙老门东店）](https://www.amap.com/place/B0H22UIR78)。已核对的 10 家门店用 `poiId` 标识，并记录公开门牌号。高德部分详情页对经纬度做了精度处理，如[芳婆糕团店](https://www.amap.com/place/B0019056XY)。本地样本全部省略坐标。未核实距离的店不能直接加入集合点附近 800 米清单。

[匹配器](../src/services/leaderboard.ts)只给已有南京 POI 补充资料。先核对城市、行政区和完整门店名，再检查双方都有的 POI ID。完整分店名允许大小写、空格、中英文括号和间隔点差异。无分店标识时还需可核对的编号或完整地址。仅同品牌、跨城、编号冲突或匹配出多条记录时都将返回 `undefined`。实时推荐仍需依据高德返回的 POI 和到店步行路线单独判断是否在 800 米内。

## 接入后续授权数据

`importListings` 是纯函数，接收已获授权且已转换为本项目字段的 JSON 数组或 JSON 字符串。它校验字段、去掉额外属性并拒绝同区同年同榜重复门店，不联网、不读取密钥、不覆盖内置样本。调用方负责核实来源和使用范围。遇到非法值会抛出异常，便于修正整批数据。

| 字段                                    | 约定                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `name`、`district`、`category`          | 门店全名、南京行政区全称、原榜单类别。可另提供 `city` 标明南京                                   |
| `year`、`observed`                      | 四位整数年份。可选布尔值 `observed` 为真时按查阅年份展示                                         |
| `dishes`                                | 菜名字符串数组。没有证据时传空数组                                                               |
| `source`、`url`                         | 公开出处名称和可供用户访问的 HTTPS 链接                                                          |
| `branch`、`address`、`poiId`、`poiName` | 可选。分店名应与全名末尾括号中的分店一致，其他字段为核实的门牌号、高德 POI 编号和关联 POI 的现名 |
| `rank`、`point`                         | 可选。仅在原始资料明确给出时提供正整数排名或 GCJ-02 的 `[经度, 纬度]`                            |

```ts
import { importListings, searchListings, matchListing } from '../src/services/leaderboard'

const breakfast = searchListings('牛肉锅贴', '秦淮区', '高德扫街榜·早餐王')
const rows = importListings(JSON.stringify(breakfast))
const match = matchListing(
  {
    name: '李记清真馆（打钉巷店）',
    city: '南京市',
    poiId: 'B001906WDQ',
  },
  rows,
)
```

实际接入时，将服务端授权数据转换为表中字段，传入 `importListings`。将输出数组传给 `searchListings` 的第四个参数和 `matchListing` 的第二个参数。前端只需接收可展示的记录。密钥留在服务端。用 `npm test -- tests/leaderboard.test.ts` 检查搜索、匹配、数据校验与同品牌误匹配边界。
