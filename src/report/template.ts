import { create } from 'qrcode'
import type { Candidate, Member, Mode, Place, Scene, Venue } from '../types'
import { themes } from './story'

export interface ReportData {
  members: Member[]
  scene: Scene
  candidate: Candidate
  venues: Venue[]
  explanation: string[]
  city: string
  live: boolean
  ai?: boolean
  created: string
}

const activity: Record<Scene, string> = {
  food: '点菜',
  coffee: '点单',
  shopping: '出片',
  games: '开局',
  park: '漫步',
}
const modes: Record<Mode, string> = { transit: '公共交通', driving: '驾车', riding: '骑行', walking: '步行' }
const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => entities[c])

// GCJ-02 marker links work outside the app and contain neither API keys nor origins.
export function navUrl(place: Place): string {
  const [x, y] = place.point
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) {
    throw new Error('地点坐标无效')
  }
  const query = new URLSearchParams({
    name: place.name,
    coordinate: 'gaode',
    src: 'WhereWeGather',
    callnative: '1',
  })
  return `https://uri.amap.com/marker?position=${x},${y}&${query}`
}

// Mobile AMap can resolve the viewer's current location if "from" is omitted.
export function directionsUrl(place: Place, mode: Mode, origin?: Place): string {
  const travel = { transit: 'bus', driving: 'car', walking: 'walk', riding: 'ride' }
  const point = (p: Place) => {
    if (!p.point.every(Number.isFinite) || Math.abs(p.point[0]) > 180 || Math.abs(p.point[1]) > 90)
      throw new Error('地点坐标无效')
    return p.point.join(',') + ',' + encodeURIComponent(p.name.replaceAll(',', '，'))
  }
  const from = origin ? '&from=' + point(origin) : ''
  return (
    'https://uri.amap.com/navigation?to=' +
    point(place) +
    from +
    '&mode=' +
    travel[mode] +
    '&coordinate=gaode&src=WhereWeGather&callnative=1'
  )
}

function navigate(place: Place, label: string): string {
  return `<a href="${escape(navUrl(place))}" target="_blank" rel="noopener noreferrer">${label}
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
      <path d="M3 13 13 3M4 3h9v9"/>
    </svg></a>`
}

// Print-ready vector QR. Only the meeting point is encoded, not the report itself.
function qr(place: Place): string {
  const { size, data } = create(navUrl({ ...place, name: place.name.slice(0, 48) })).modules
  let path = ''
  for (let i = 0; i < data.length; i++) {
    if (data[i]) path += `M${i % size} ${Math.floor(i / size)}h1v1h-1z`
  }
  return `<svg role="img" aria-label="集合点高德导航二维码" width="98" height="98" viewBox="-4 -4 ${size + 8} ${size + 8}" shape-rendering="crispEdges">
    <rect x="-4" y="-4" width="100%" height="100%" fill="white"/><path d="${path}" fill="#221b3d"/>
  </svg>`
}

function commute({ members, candidate: c }: ReportData): string {
  const relative = (minutes: number) =>
    Math.min(100, Math.max(0, (minutes / Math.max(1, c.max)) * 100)).toFixed(2)
  return members
    .map((m, i) => {
      const r = c.routes[i]
      const color = /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#6C46F8'
      const delta = Number((r.minutes - c.mean).toFixed(2))
      const travel = r.lines?.[0] === '全程步行' ? 'walking' : m.mode
      const mode = modes[travel]
      const change = mode === '公共交通' ? escape(r.transfers) + ' 次' : '—'
      return `<tr style="--tone:${color}">
      <th scope="row"><div class="friend"><span class="face">${escape(m.emoji)}</span>
        <div>${escape(m.name)}<small>${escape(m.origin.name)}</small></div>
      </div></th>
      <td class="mode"><a href="${escape(directionsUrl(c, travel))}" title="从当前位置前往集合点" target="_blank" rel="noopener noreferrer">${escape(mode)} ↗</a>${mode === '公共交通' ? '<span class="mobile"> · 换乘 ' + change + '</span>' : ''}</td>
      <td class="changes">${change}</td>
      <td class="minutes"><div class="compare">
        <div class="track"><div style="width:${relative(r.minutes)}%"></div><i style="left:${relative(c.mean)}%"></i></div>
        <b>${escape(r.minutes)} 分</b>
      </div></td>
      <td class="delta"><span class="mobile">较均值 </span>${delta > 0 ? '+' : ''}${delta} 分</td>
    </tr>`
    })
    .join('')
}

function shortlist(venues: Venue[], live: boolean): string {
  if (!venues.length) return '<p class="empty">附近暂未找到匹配的场地，大家先在集合点碰头吧。</p>'
  const items = venues.slice(0, 3).map((v, i) => {
    const price = v.price == null ? '人均未知' : v.price === 0 ? '免费' : '人均 ¥' + escape(v.price)
    const tags = v.tags.filter((tag) => !/^步行\s*\d+/.test(tag)).slice(0, 2)
    return `<article>
      <div class="rank"><b>0${i + 1}</b>${v.rating ? '<span>★ ' + escape(v.rating) + '</span>' : ''}${price}</div>
      <h3>${escape(v.name)}</h3>
      <p>${tags.map(escape).join(' · ')}</p>
      ${v.signature?.length ? '<p class="dish">可询问 · ' + v.signature.slice(0, 2).map(escape).join('、') + '</p>' : ''}
      ${v.sourceLabel ? '<small class="source">参考 · ' + escape(v.sourceLabel) + '</small>' : ''}
      ${v.coupon ? '<mark>' + (live ? '聚会券' : '示例券') + ' · ' + escape(v.coupon) + '</mark>' : ''}
      <div class="walk"><span>步行 ${escape(v.distance)} 米</span>${navigate(v, '高德导航')}</div>
    </article>`
  })
  return `<div class="cards">${items.join('')}</div>`
}

export function renderReport(data: ReportData): string {
  const { candidate: c, members, city, created, venues, scene, live, ai, explanation } = data
  const title = `${escape(city)} · ${members.length} 人${escape(themes[scene])}`
  const author = ai === undefined ? '生成来源未记录' : ai ? 'AI 生成' : '本地规则生成'
  const stages = ['集合', '同行', venues.length ? activity[scene] : '提议']
  const summary = explanation
    .slice(0, 3)
    .map((line, i) => `<li><b>${escape(stages[i])}</b><p>${escape(line)}</p></li>`)
    .join('')
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>${escape(c.name)}集合 · ${title}聚会方案书 | 在哪聚</title>
  <style>${styles}</style>
</head>
<body>
<main>
  <header>
    <div class="brand"><strong><span aria-hidden="true">✦</span> 在哪聚 <small>Where We Gather</small></strong><time>${escape(created)}</time></div>
    <div class="cover">
      <div><p>${title}<span>${live ? '聚会方案书' : '演示方案书'}</span></p>
        <h1>${escape(c.name)}<span>见！</span></h1>
        ${navigate(c, '高德导航到集合点')}
      </div>
      <div class="score"><b>${escape(c.score)}</b>聚会公平指数</div>
    </div>
  </header>
  <section class="summary">
    <div class="title"><h2><span aria-hidden="true">✦</span> 咱们这样聚</h2><small>${author}</small></div>
    <ol>${summary}</ol>
  </section>
  <section>
    <div class="title"><h2>大家怎么来</h2><p>平均 <b>${Number(c.mean.toFixed(2))}</b> 分钟　最长 <b>${escape(c.max)}</b> 分钟</p></div>
    <table aria-label="全员通勤可达性对比">
      <thead><tr><th scope="col">成员与出发地</th><th scope="col">出行方式</th><th scope="col">换乘</th>
        <th scope="col">预计耗时 <span>丨 均值线</span></th><th scope="col">较均值</th></tr></thead>
      <tbody>${commute(data)}</tbody>
    </table>
  </section>
  <section>
    <div class="title"><h2>${live ? '附近优选场地' : '高德扫街榜 · 优选场地'}</h2><p>${live ? '高德周边检索' : '榜单示例'} · 800 米内</p></div>
    ${shortlist(venues, live)}
  </section>
  <footer><div><strong>扫码在高德查看集合点</strong>
    <p>${
      live
        ? '时间与路线为生成时的估算。到店前请确认营业状态，点单建议以当日菜单为准。'
        : '演示沙盘的路线、门店、榜单与优惠均为示例。门店坐标为模拟点，优惠不可核销。'
    }</p>
    <p>手机上点击出行方式，可从当前位置规划路线。导航需要联网，转发前请确认伙伴们愿意分享出发地。</p>
  </div>${qr(c)}</footer>
</main>
</body>
</html>`.replace(/[ \t]+$/gm, '')
}

const styles = `
*{box-sizing:border-box}
body{margin:0;color:#211d32;background:#f3f3fb;font:14px/1.55 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{max-width:844px;margin:auto;padding:20px}
h1,h2,h3,p{margin:0}
header,section{border-radius:22px;box-shadow:0 3px 15px #30235207}
header{background:linear-gradient(115deg,#5630d8,#6c46f8 58%,#875bf5);color:white;padding:25px 32px;position:relative;overflow:hidden;isolation:isolate}
header:before,header:after{content:"";position:absolute;z-index:-1}
header:before{inset:0 0 0 40%;background:radial-gradient(#ffffff38 1px,transparent 1.5px) 0 0/16px 16px;mask-image:linear-gradient(90deg,transparent,#000)}
header:after{width:65%;height:150px;right:-9%;top:36%;transform:rotate(-26deg);border:1px solid #ffffff44;border-radius:100%;box-shadow:0 0 0 26px #ffffff0d,0 0 0 56px #ffffff0b}
.brand,.cover,.title,footer,.walk,.rank,.compare,.friend{display:flex;align-items:center;justify-content:space-between;gap:10px}
.brand strong{font-size:18px;letter-spacing:-.5px}.brand small{font-size:13px;letter-spacing:0;margin-left:5px}
.brand span,.cover h1 span{color:#e3fe8e}
time{font-size:12px;color:#efeaff;text-align:right}
.cover{margin-top:22px}
.cover p{font-size:13px;font-weight:550;color:#f5edff}
.cover p span{display:inline-block}.cover p span:before{content:"／";margin:0 8px}
h1{line-height:1.24;font-size:clamp(32px,6vw,45px);letter-spacing:-1.3px;margin:6px 0 15px}
h1 span{white-space:nowrap}
a{display:inline-flex;align-items:center;justify-content:center;gap:4px;color:#5731d6;font-size:12px;font-weight:700;text-decoration:none}
a:hover{text-decoration:underline}a:focus-visible{outline:3px solid #ffba00}
.cover a{background:white;padding:9px 15px;border-radius:40px;box-shadow:0 4px 12px #3717a030;font-size:13px}
.score{flex:none;display:grid;align-content:center;text-align:center;border-radius:50%;width:129px;aspect-ratio:1;background:#e1fc88;color:#2a1a50;box-shadow:0 0 0 7px #ffffff30,0 12px 20px #3817af36;font-size:13px;font-weight:700;margin-right:13px;transform:rotate(5deg)}
.score b{font-size:56px;letter-spacing:-3px;line-height:1.06;margin-bottom:3px;font-weight:850}
section{margin-top:14px;padding:21px 25px;background:white}
.summary{background:#efeafd;border:1px solid #ded6fa;color:#483786}
.summary h2{font-size:17px;color:#5430ca}
.summary small{font-size:12px;color:#5e5084}
.summary ol{margin:0;padding:0;display:grid;gap:8px}
.summary li{display:grid;grid-template-columns:42px 1fr;gap:10px;align-items:start;line-height:1.65}
.summary li b{background:#fff9;font-size:12px;line-height:23px;text-align:center;color:#6041c9;border-radius:6px}
.summary li p{color:#3d315e;text-wrap:pretty}
h2{font-size:19px;letter-spacing:-.4px}
.title{flex-wrap:wrap;margin-bottom:14px;gap:6px}
.title p{font-size:12px;color:#69667d}.title b{color:#6041de;font-size:16px}
table{border-spacing:0;width:100%;text-align:left;table-layout:fixed;font-size:13px}
thead th{background:#f6f6fb;padding:9px 6px;color:#6a687c;font-weight:500;font-size:12px}
thead th:nth-child(1){width:26%;border-radius:10px 0 0 10px}
thead th:nth-child(2){width:14%}
thead th:nth-child(3){width:10%}
thead th:nth-child(5){width:13%;border-radius:0 10px 10px 0}
thead span{color:#6c46f8}th:last-child,td:last-child{text-align:right}
tbody td,tbody th{padding:11px 6px;border-bottom:1px solid #eeedf4}
tbody tr:last-child>*{border:0}
.friend{justify-content:start;font-size:14px}
.friend small{display:block;color:#69667d;font-size:12px;font-weight:400}
.face{flex:none;font-size:21px;text-align:center;line-height:34px;width:34px;border-radius:50%;background:color-mix(in srgb,var(--tone) 20%,white)}
.track{width:100%;height:10px;background:#f0eff6;border-radius:10px;position:relative}
.track div{height:100%;background:var(--tone);border-radius:10px}
.track i{position:absolute;border-left:2px dashed #6241c5;height:18px;top:-4px}
.compare b{flex:none;min-width:38px;text-align:right}
.mobile{display:none}
.delta{color:#67637a}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
article{padding:14px;display:flex;flex-direction:column;background:#fafafe;border:1px solid #e9e8f3;border-radius:15px;color:#65617b;font-size:12px}
.rank{justify-content:start;gap:7px}
.rank b{font-size:16px;font-weight:900;color:#6642e3;font-style:italic;margin-right:auto}
.rank span{color:#a2570a;font-weight:700}
h3{font-size:16px;margin:8px 0 2px;color:#262039}
.dish{margin-top:4px;color:#4c37a0}
.source{font-size:11px;color:#67637a;margin-top:2px}
mark{margin-top:8px;font-size:11px;padding:4px 6px;align-self:flex-start;border-radius:6px;background:#ffebdf;color:#aa3b21;font-weight:600}
.walk{margin-top:auto;padding-top:13px;flex-wrap:wrap;gap:5px}
.walk a{min-height:28px}
footer{padding:16px 20px 0;color:#706c82;font-size:12px;line-height:1.8}
footer strong{color:#50436d;font-size:13px}
footer svg{flex:none}
@media screen and (max-width:680px){
  main{padding:10px}header,section{border-radius:17px}header{padding:18px}
  section{padding:16px;margin-top:10px}.cover{margin-top:17px}
  .brand strong{font-size:16px}.brand small,.cover p,time{font-size:11px}
  .score{width:90px;margin-right:3px;font-size:11px}.score b{font-size:38px}
  .cover a{font-size:12px;padding:9px 12px}
  .summary li{grid-template-columns:34px 1fr;gap:8px}
  h2{font-size:17px}.title{margin-bottom:8px}
  table,tbody{display:block}thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  tbody tr{display:grid;grid-template-columns:1fr auto;align-items:center;gap:8px 10px;padding:12px 0;border-block-start:1px solid #efedf6}
  tbody th,tbody td{padding:0;border:0}.friend{gap:7px}
  .changes{display:none}.mode,.delta{font-size:12px;text-align:right}
  .mobile{display:inline}.delta{justify-self:end}
  .cards{grid-template-columns:1fr}article{padding:13px 16px}h3{margin-top:2px}
  .walk{padding-top:6px}.walk a{min-height:34px;font-size:13px}
  footer{padding:14px 7px 0}footer svg{width:86px;height:86px}
}
@media screen and (max-width:380px){
  .brand small{display:none}.score{width:78px;font-size:10px}.score b{font-size:33px}
  .cover p span{display:block}.cover p span:before{display:none}
  .friend{font-size:13px}.face{width:29px;line-height:29px;font-size:18px}
  footer{flex-direction:column}footer svg{width:98px;height:98px}
}
@page{size:A4;margin:10mm}
@media print{
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{background:white;font-size:12px}main{padding:0}
  header,section,article,footer,tr{break-inside:avoid;box-shadow:none}
  header{padding:14px 24px}.cover{margin-top:8px}h1{font-size:32px;margin:5px 0}
  .cover a{padding:4px 10px;font-size:12px}
  .score{width:100px;font-size:11px}.score b{font-size:41px}
  section{padding:10px 14px;margin-top:8px;border:1px solid #e7e5f2}
  .title{margin-bottom:7px}h2{font-size:16px}h3{font-size:14px}
  .summary ol{gap:3px}.summary li{line-height:1.45}.summary li b{line-height:18px}
  tbody td,tbody th,thead th{padding:5px}.friend{font-size:12px;line-height:1.35}
  .face{width:27px;line-height:27px;font-size:17px}
  article{padding:9px;font-size:11px}.walk{padding-top:4px}.walk a{min-height:18px}
  footer{padding:10px 8px 0;font-size:11px}
}
`
