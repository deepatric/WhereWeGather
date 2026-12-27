/**
 * Public, individually sourced references. These are historical/editorial facts,
 * not a live ranking or an 800 m shortlist. See docs/leaderboard.md.
 */
import type { Point } from '../types'

export interface Listing {
  name: string
  district: string
  category: string
  year: number
  source: string
  url: string
  dishes: string[]
  branch?: string
  rank?: number
  address?: string
  poiId?: string
  poiName?: string
  point?: Point
  // Unversioned web lists use the observation year, not an award year.
  observed?: boolean
}

export const districts = {
  秦淮区: '320104',
  玄武区: '320102',
  鼓楼区: '320106',
  建邺区: '320105',
  雨花台区: '320114',
  江宁区: '320115',
  浦口区: '320111',
  栖霞区: '320113',
  六合区: '320116',
  溧水区: '320117',
  高淳区: '320118',
}

const base = 'https://www.amap.com/ranking/nanjing'
// A listing title and its linked POI's current display name may differ.
const poiNames: Record<string, string> = { B0HK57KKQG: '馬鸿興·川小馆(新街口店)' }
type Example = [
  district: keyof typeof districts,
  name: string,
  dishes: string[],
  poiId?: string,
  address?: string,
]

function record([district, name, dishes, poiId, address]: Example, list: 'food' | 'shop'): Listing {
  const observed = list === 'shop'
  return {
    name,
    district,
    dishes,
    poiId,
    address,
    poiName: poiId && poiNames[poiId],
    branch: name.match(/\(([^()]+)\)$/)?.[1],
    year: observed ? 2026 : 2025,
    category: observed ? '烟火小店 · 页面采样' : '高德状元榜·美食',
    source: observed ? '高德地图 · 2026 年查阅' : '高德地图',
    url: base + '/' + list + '/' + districts[district],
    observed,
  }
}

// Restaurant names and dish names only. No review text or inferred positions.
const annual: Example[] = [
  ['秦淮区', '芳婆糕团店(王府大街店)', ['乌饭团', '桂花酒酿元宵'], 'B0019056XY', '王府大街50号'],
  ['秦淮区', '鲍师傅糕点(新街口店)', ['海苔肉松小贝'], 'B0FFHXHP11', '中山南路67号大华戏院一楼北侧门面房'],
  ['秦淮区', '胖鱼头(秦淮河夫子庙店)', ['红烧鱼头']],
  ['秦淮区', '天汉亭韩国拌饭(南京抄纸巷总店)', ['海鲜饼', '芝士拌饭']],
  ['秦淮区', '徐家鸭子店(秦虹南路总店)', ['南京烤鸭']],
  ['玄武区', 'COMMUNE幻师(总统府1912店)', ['金沙翅', '熔岩蛋糕'], 'B0FFKHKG90', '长江后街南京1912街区10号楼'],
  ['玄武区', '小厨娘民国会客厅(总统府1912店)', ['梅花糕', '脆皮烤鸭'], 'B0H04K5Q1Q', '长江路288号'],
  ['玄武区', '同庆楼(常发广场店)', ['红烧肉'], 'B0FFHFMEID', '红山路88号常发广场4层'],
  ['玄武区', '西来顺(小卫街总店)', ['牛肉面', '锅贴']],
  ['鼓楼区', '马鸿兴·川小馆(新街口店)', ['冰川茄子', '宫保虾球'], 'B0HK57KKQG', '慈悲社1号之3铺位'],
  ['鼓楼区', '清真·西北桥头拉面大王(丁家桥店)', ['牛肉锅贴']],
  ['鼓楼区', '百串烧烤城(鼓楼店)', ['烤鸡中翅', '蒜蓉扇贝']],
  ['鼓楼区', 'La Mia Casa意式小馆(南北秀村小区店)', ['黑松露火腿蘑菇披萨', '草莓提拉米苏']],
  ['建邺区', '安家桂花汤圆(茶南店)', ['桂花汤圆'], 'B0FFHGN4O3', '茶南兆园76号'],
  ['建邺区', '细雨江南·南京菜(奥体博览中心店)', ['鱼头泡饼']],
  ['雨花台区', '馬伍旺川菜(安德门店)', ['辣子鸡', '土豆丝']],
  ['雨花台区', 'Bco豆库(雨花客厅店)', ['辣味鲜虾馅饼']],
  ['江宁区', '苏之北土菜馆(江宁天景山店)', ['地锅鸡', '跳跳蛙']],
  ['江宁区', '紫腾大院(江宁店)', ['鱼头汤', '梅干菜烧饼']],
  ['浦口区', '香山湖南京山里菜(老山店)', ['鱼头汤', '槐花炒蛋']],
  ['浦口区', '和记·北京烤鸭(明发新城店)', ['北京烤鸭', '羊蝎子']],
  ['栖霞区', '香山湖家家宴(马群花港路店)', ['烙馍茶馓']],
]

const neighborhood: Example[] = [
  ['秦淮区', '八八餐厅(升州路)', ['椒盐鸡翅', '酸菜鱼']],
  ['秦淮区', '翠竹小馆', ['酱骨牛蛙']],
  ['玄武区', '笑云开汤包店(网巾路店)', ['汤包']],
  ['玄武区', '潮粥馆(长江花园南区店)', ['海鲜粥', '生腌虾']],
  ['鼓楼区', '永宝小馆(四卫头35号楼店)', ['小炒肉']],
  ['鼓楼区', '澳门轩(狮子桥店)', ['黑椒猪扒饭']],
  ['建邺区', '华丽砂锅店(南湖东路店)', ['炒酿皮']],
  ['建邺区', '肥肠面馆(文体路总店)', ['肥肠炒面']],
  ['雨花台区', '炳生面馆(小行路店)', ['猪蹄焖面']],
  ['雨花台区', '福州小馆(紫悦广场店)', ['章鱼饼', '炒粉干']],
  ['江宁区', '金鼎记镇江锅盖面(通淮街店)', ['锅盖面']],
  ['江宁区', '东北小厨(翰香苑店)', ['锅包肉']],
  ['浦口区', '蚌全面(亚东滨江和园店)', ['肉丝面']],
  ['栖霞区', '城东第一锅面馆(金尧路店)', ['干挑面', '腰花汤']],
  ['栖霞区', '羊角村(水平方美食广场店)', ['三杯鸡', '虾仁豆腐']],
  ['六合区', '新集乃林老母鸡(新集店)', ['老母鸡汤']],
  ['溧水区', '羊羊羊肉馆(宏泰花苑西区店)', ['清汤羊肉锅']],
]

export const nanjingListings: Listing[] = [
  {
    name: '李记清真馆(打钉巷店)',
    district: '秦淮区',
    branch: '打钉巷店',
    poiId: 'B001906WDQ',
    address: '朝天宫街道评事街打钉巷1号',
    dishes: ['牛肉锅贴'],
    category: '高德扫街榜·早餐王',
    year: 2026,
    source: '南京发布',
    url: 'https://www.sina.cn/news/detail/5341919426906378.html',
  },
  {
    name: '明丰渔歌·渔宴',
    district: '江宁区',
    dishes: ['酥皮烤鸭'],
    category: '高德状元榜·美食',
    year: 2026,
    source: '新浪财经转载',
    url: 'https://finance.sina.com.cn/jjxw/2026-09-10/doc-inirinuw7753600.shtml',
  },
  {
    name: '南京大牌档(老门东店)',
    district: '秦淮区',
    branch: '老门东店',
    dishes: ['烤鸭包', '美龄粥'],
    category: '高德状元榜·美食',
    year: 2025,
    source: '高德地图',
    url: base,
    poiId: 'B0H22UIR78',
    poiName: '南京大牌档(夫子庙老门东店)',
    address: '边营7号',
  },
  {
    name: '滨寿司(新街口中央商场店)',
    district: '秦淮区',
    branch: '新街口中央商场店',
    dishes: ['鹅肝寿司', '火炙焦糖三文鱼'],
    category: '高德状元榜·美食',
    year: 2025,
    source: '高德地图',
    url: base,
    poiId: 'B0JU35336G',
    address: '中山南路79号中央商场7层',
  },
  ...annual.map((row) => record(row, 'food')),
  ...neighborhood.map((row) => record(row, 'shop')),
]
