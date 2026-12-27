import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  ChevronRight,
  Crown,
  MapPin,
  Footprints,
  Sparkles,
  Star,
  Ticket,
  Flame,
  ExternalLink,
  LoaderCircle,
  Trophy,
  Navigation,
  Info,
  ChartNoAxesColumn,
  CircleCheck,
  X,
} from 'lucide-react'
import { animate, motion } from 'framer-motion'
import { directionsUrl, navUrl } from '../report/template'
import { modes, scenes } from '../constants'
import { Avatar } from './Avatar'
import { Leaderboard } from './Leaderboard'
import type { Candidate, Plan, Venue } from '../types'

function shortName(name: string) {
  return /[（(]地铁站[）)]$/.test(name) ? name.replace(/[（(]地铁站[）)]$/, '').split('·')[0] : name
}

const photos = {
  food: ['1563245372-f21724e3856d', '1666278172017-ad93e14c329d', '1544025162-d76694265947'],
  coffee: ['1514432324607-a09d9b4aefdd', '1543007630-9710e4a00a20', '1555507036-ab1f4038808a'],
  games: ['1610890716171-6b1bb98ffd09', '1606167668584-78701c57f13d', '1511512578047-dfb367046420'],
  shopping: ['1519567241046-7f570eee3ce6', '1516035069371-29a1b244cc32', '1452860606245-08befc0ff44b'],
  park: ['1519331379826-f10be5486c6f', '1470770841072-f978cf4d019e', '1473448912268-2022ce9509d8'],
}
function Count({ n }: { n: number }) {
  const [v, set] = useState(n)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      set(n)
      return
    }
    const controls = animate(0, n, { duration: 0.64, ease: 'easeOut', onUpdate: (v) => set(Math.round(v)) })
    return () => controls.stop()
  }, [n])
  return <>{v}</>
}
function Dial({ score }: { score: number }) {
  return (
    <div className="dial">
      <svg viewBox="0 0 100 100">
        <defs>
          <linearGradient id="score" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#5030ec" />
            <stop offset="1" stopColor="#a884ff" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r="44" stroke="#e3ddff" fill="#ffffff88" strokeWidth="8" />
        <motion.circle
          cx="50"
          cy="50"
          r="44"
          stroke="url(#score)"
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          transform="rotate(-90 50 50)"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: score / 100 }}
          transition={{ duration: 0.8 }}
        />
      </svg>
      <b>
        <Count n={score} />
      </b>
      <small>公平指数</small>
    </div>
  )
}
interface ResultProps {
  plan: Plan
  selected: number
  venues: Venue[]
  explanation: string[]
  ai: boolean
  loading: boolean
  details: () => void
  report: () => void
  venue: (v: Venue) => void
}
export function Results(p: ResultProps) {
  const { plan, selected, venues } = p,
    c = plan.candidates[selected]
  const isNanjing = /^南京市?$/.test(plan.city)
  return (
    <div className="results">
      <div className="card best">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="crown">
              <Crown size={17} fill="#FFCB34" color="#F4AC12" />
              {selected === 0 ? '最佳聚会点' : '备选聚会点'}
            </div>
            <a
              className="destination"
              href={navUrl(c)}
              title={'高德地图打开 ' + c.name}
              target="_blank"
              rel="noreferrer"
            >
              <strong>{shortName(c.name)}</strong>
              <ArrowUpRight size={19} />
            </a>
            <div className="location">
              <MapPin size={13} />
              <span className="truncate">
                {plan.city.replace(/市$/, '')}市 · {c.address || '推荐商圈'}
              </span>
            </div>
          </div>
          <button onClick={p.details} title="查看公平指数计算方法">
            <Dial score={c.score} />
          </button>
        </div>
        <button className="metrics" onClick={p.details} title="查看全员通勤明细">
          {[
            [Math.round(c.mean), '平均耗时'],
            [c.max, '最长耗时'],
            [c.max - c.min, '耗时差'],
          ].map(([v, name]) => (
            <div key={name}>
              <div>
                <b>
                  <Count n={+v} />
                </b>{' '}
                分钟
              </div>
              <span>{name}</span>
            </div>
          ))}
        </button>
        <button className="explanation" onClick={p.details}>
          <div>
            <Sparkles size={15} fill="currentColor" />
            {p.ai ? 'AI 聚会解读' : '智能解读'}
            <span>
              通勤明细
              <ChevronRight size={13} />
            </span>
          </div>
          <p>{p.explanation.slice(0, 2).join('')}</p>
        </button>
      </div>
      <div className="card around">
        <div className="sectionHeading nearbyTitle">
          <h2>
            <Flame className="fire" fill="#ff733c" />
            {plan.live ? '周边好去处' : '高德扫街榜'}
            {isNanjing ? <small>{!plan.live && '示例 · '}800m</small> : !plan.live && <small>示例</small>}
          </h2>
          {isNanjing ? (
            <Leaderboard />
          ) : (
            <span className="radius">
              <Footprints size={14} />
              步行 800m 内
            </span>
          )}
        </div>
        {p.loading ? (
          <div className="status">
            <LoaderCircle size={20} className="animate-spin" />
            正在核验步行距离…
          </div>
        ) : venues.length === 0 ? (
          <div className="status">暂未找到步行 800 米内的匹配场地，试试换个场景或集合点。</div>
        ) : (
          venues.map((v, i) => (
            <button key={v.name + i} className="venue" onClick={() => p.venue(v)}>
              <span className="photo">
                <img src={'./images/' + photos[plan.scene][i] + '.webp'} alt="场景配图" />
                <i>{i + 1}</i>
              </span>
              <span className="min-w-0 flex-1">
                <span className="shopTitle">
                  <b>{v.name}</b>
                  {v.coupon && <small>优选好店</small>}
                  {v.sourceLabel && <small>榜单收录</small>}
                </span>
                <span className="shopInfo">
                  {v.rating != null && (
                    <strong>
                      <Star size={12} fill="currentColor" />
                      {v.rating}
                    </strong>
                  )}
                  {v.price != null && (v.price ? '¥' + v.price + '/人' : '免费')}
                  <i />
                  步行 {Math.round(v.distance)}m
                </span>
                {v.coupon ? (
                  <span className="ticket">
                    <Ticket size={12} />
                    {v.coupon}
                  </span>
                ) : v.signature?.length ? (
                  <span className="tags">
                    {v.signature.map((dish) => (
                      <span key={dish}>{dish}</span>
                    ))}
                  </span>
                ) : (
                  <span className="tags">
                    {v.tags.slice(0, 2).map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </span>
                )}
              </span>
              <ChevronRight size={15} color="#adb1c1" />
            </button>
          ))
        )}
        <button className="primary reportBtn" onClick={p.report} disabled={p.loading}>
          <Sparkles size={19} color="#ffdc57" fill="#ffdc57" />
          生成聚会方案书
          <ArrowUpRight size={18} />
        </button>
      </div>
    </div>
  )
}

export function Candidates({
  plan,
  selected,
  onSelect,
}: {
  plan: Plan
  selected: number
  onSelect: (i: number) => void
}) {
  return (
    <div className="candidates card">
      {plan.candidates.map((c, i) => (
        <button key={i} className={selected === i ? 'selected' : ''} onClick={() => onSelect(i)}>
          <span>
            {selected === i ? (
              <CircleCheck size={15} fill="currentColor" className="check" />
            ) : (
              <MapPin size={14} />
            )}
            <b title={c.name}>{shortName(c.name)}</b>
          </span>
          <small>
            公平指数 <strong>{c.score}</strong>
          </small>
        </button>
      ))}
    </div>
  )
}

export function VenueCard({ v, plan }: { v: Venue; plan: Plan }) {
  const storageKey = 'wwg-coupon-' + v.name
  const [claimed, set] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) === '1'
    } catch {
      return false
    }
  })
  function claim() {
    set(true)
    try {
      sessionStorage.setItem(storageKey, '1')
    } catch {
      return
    }
  }
  return (
    <div className="venueDetail">
      <div className="flex gap-3 flex-wrap">
        {v.rating && (
          <strong className="flex items-center gap-1 text-orange-500">
            <Star size={15} fill="currentColor" />
            {v.rating}
          </strong>
        )}
        {v.price != null && <span>{v.price ? '人均 ¥' + v.price : '免费'}</span>}步行 {v.distance} 米
      </div>
      <p>{v.address || v.city}</p>
      <div className="flex flex-wrap gap-2">
        {v.rank && <span>🔥 高德扫街榜 TOP{v.rank} · 示例</span>}
        {v.tags.map((tag) => (
          <span key={tag}>{tag}</span>
        ))}
      </div>
      {v.sourceLabel && v.sourceUrl && (
        <section className="venueSource">
          {v.signature?.length ? <strong>代表菜 · {v.signature.join('、')}</strong> : null}
          <a href={v.sourceUrl} target="_blank" rel="noreferrer">
            {v.sourceLabel} <ExternalLink size={13} />
          </a>
        </section>
      )}
      {v.coupon && (
        <button className="claim" disabled={claimed} onClick={claim}>
          <Ticket /> {v.coupon} <b>{claimed ? '已领取 · 演示' : '领取示例券'}</b>
        </button>
      )}
      <p className="muted">
        {plan.live
          ? '周边检索结果，图片仅作场景示意。营业时间和价格请以门店为准。'
          : '演示商家、坐标、排名和优惠均为样例，无法核销。'}
      </p>
      <a className="primary" href={navUrl(v)} target="_blank" rel="noreferrer">
        <Navigation size={18} />
        在高德地图查看{plan.live ? '' : '示例点'}
      </a>
    </div>
  )
}

export function Commutes({ plan, c, explanation }: { plan: Plan; c: Candidate; explanation: string[] }) {
  return (
    <div className="commutes">
      <p>{explanation.join('')}</p>
      {plan.members.map((m, i) => {
        const r = c.routes[i]
        return (
          <div key={m.id} className="commute">
            <Avatar member={m} />
            <div className="flex-1 min-w-0">
              <div className="flex justify-between gap-1">
                <strong className="truncate">
                  {m.name} · {m.origin.name}
                </strong>
                <b className="shrink-0">{r.minutes} 分钟</b>
              </div>
              <div className="track">
                <div style={{ width: (100 * r.minutes) / Math.max(1, c.max) + '%', background: m.color }} />
              </div>
              <small>
                {r.lines?.join(' → ') || modes[m.mode].name} · {(r.distance / 1000).toFixed(1)} km{' '}
                {m.mode === 'transit' && ' · 换乘 ' + r.transfers + ' 次'}{' '}
                <a
                  href={directionsUrl(c, r.lines?.[0] === '全程步行' ? 'walking' : m.mode, m.origin)}
                  className="text-brand"
                  target="_blank"
                  rel="noreferrer"
                >
                  路线 ↗
                </a>
              </small>
            </div>
          </div>
        )
      })}
      <div className="formula">
        <b>
          <Info size={15} />
          公平指数 {c.score} · 标准差 {c.sigma.toFixed(1)} 分钟
        </b>
        <p>综合成本 = 平均耗时 × 0.30 + 最长耗时 × 0.25 + 标准差 × 0.45 + 平均换乘次数 × 4。</p>
        <p>
          指数从 100 分扣除综合成本的 1/5 与耗时方差的 1/10，最低 0
          分。公平优先先比较耗时差，总耗时短先比较总分钟数，平局时选综合成本低的方案。
        </p>
      </div>
      <a className="primary" href={navUrl(c)} target="_blank" rel="noreferrer">
        高德地图查看集合点 <ExternalLink size={16} />
      </a>
    </div>
  )
}
export function Business({
  plan,
  c,
  venues,
  close,
}: {
  plan: Plan
  c: Candidate
  venues: Venue[]
  close: () => void
}) {
  const count = venues.filter((v) => v.coupon).length
  return (
    <motion.div className="business card" initial={{ opacity: 0, y: -15 }} animate={{ opacity: 1, y: 0 }}>
      <div className="sectionHeading">
        <h2>
          <ChartNoAxesColumn />
          商业模式透视
        </h2>
        <button title="关闭透视" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <div className="funnel">
        {[
          ['意图捕获', plan.members.length + ' 人 · ' + scenes[plan.scene][1]],
          ['空间围栏筛选', c.name + ' · 步行 800 m'],
          [plan.live ? '商户热度加权' : '扫街榜热度加权', venues.length + ' 个匹配场地'],
          ['原生推广转化', count ? count + ' 张示例专属券' : '暂无合作权益'],
        ].map(([l, v], i) => (
          <div key={l}>
            <span>0{i + 1}</span>
            <div>
              {l}
              <b>{v}</b>
            </div>
          </div>
        ))}
      </div>
      <p>
        顺路度 × 热度 × 场景契合度决定排序，优惠不影响排名。
        {plan.live ? '实时热度取自 POI 评分和检索顺序。' : '榜单与权益为演示数据。'}
      </p>
      <h3>
        <Trophy size={16} />
        转化测算 · 假设曝光 10,000 次
      </h3>
      <div className="modelBars">
        {[
          ['点击', '8% · 800'],
          ['领券', '25% · 200'],
          ['核销', '30% · 60'],
        ].map(([a, b], i) => (
          <div key={a} style={{ width: 100 - i * 15 + '%' }}>
            {a}
            <b>{b}</b>
          </div>
        ))}
      </div>
      <strong>CPM ¥30　·　核销 CPA ¥5</strong>
      <p>按投放成本 ¥300 估算，各环节转化率以上一步为基数。仅供评审演示。</p>
    </motion.div>
  )
}
