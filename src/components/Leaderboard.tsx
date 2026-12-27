import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, ChevronRight, ExternalLink, MapPin, RotateCcw, Search, Soup } from 'lucide-react'
import { listings, searchListings, type Listing } from '../services/leaderboard'
import { Dialog } from './Dialogs'
import '../leaderboard.css'

const districts = [...new Set(listings.map((row) => row.district))]
const categories = [...new Set(listings.map((row) => row.category))]

function placeUrl(row: Listing) {
  if (row.poiId) return 'https://www.amap.com/place/' + row.poiId
  const query = new URLSearchParams({
    keyword: row.name,
    city: '南京',
    src: 'WhereWeGather',
    callnative: '1',
  })
  return 'https://uri.amap.com/search?' + query
}

function Catalogue() {
  const [query, setQuery] = useState('')
  const [district, setDistrict] = useState('')
  const [category, setCategory] = useState('')
  const rows = searchListings(query, district, category)
  const reset = () => {
    setQuery('')
    setDistrict('')
    setCategory('')
  }
  return (
    <section className="njBoard">
      <p className="njIntro">
        探索南京 {districts.length} 个区的历史上榜门店。这里可跨区查找，附近推荐只显示步行 800 米内的场地。
      </p>
      <div className="njFilters">
        <label>
          <Search size={17} />
          <input
            aria-label="搜索榜单"
            type="search"
            placeholder="搜店名、商圈或菜名，如牛肉锅贴"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select aria-label="筛选行政区" value={district} onChange={(e) => setDistrict(e.target.value)}>
          <option value="">全部区域</option>
          {districts.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select aria-label="筛选榜单" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">全部榜单</option>
          {categories.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      <div className="njCount">
        <span aria-live="polite">
          找到 <b>{rows.length}</b> 家 · 展示顺序不代表名次
        </span>
        {(query || district || category) && (
          <button onClick={reset}>
            <RotateCcw size={13} /> 重置
          </button>
        )}
      </div>
      <div className="njGrid" key={query + '|' + district + '|' + category}>
        {rows.map((row) => (
          <article key={row.name + row.category + row.year}>
            <div className="njCaption">
              <span>{row.district}</span>
              {row.observed ? row.year + ' 年查阅 · 烟火小店' : row.year + ' ' + row.category}
            </div>
            <h3>{row.name}</h3>
            <p className="njDish">
              <Soup size={15} />
              {row.dishes.join('、')}
            </p>
            {row.address && (
              <p className="njAddress">
                <MapPin size={14} />
                {row.address}
              </p>
            )}
            <div className="njLinks">
              <a href={row.url} target="_blank" rel="noreferrer" aria-label={row.name + '榜单出处'}>
                出处 · {row.source} <ExternalLink size={12} />
              </a>
              <a href={placeUrl(row)} target="_blank" rel="noreferrer" aria-label={row.name + '高德地图'}>
                {row.poiId ? '高德查看' : '高德搜索'}
                <ArrowUpRight size={15} />
              </a>
            </div>
          </article>
        ))}
        {!rows.length && (
          <div className="njEmpty">
            <Search size={26} />
            <b>没有找到匹配的门店</b>
            <p>试试其他菜名，或放宽筛选条件。</p>
            <button onClick={reset}>查看全部门店</button>
          </div>
        )}
      </div>
    </section>
  )
}

export function Leaderboard() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="njTrigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        南京榜单 {listings.length} <ChevronRight size={14} />
      </button>
      {open &&
        createPortal(
          <Dialog title="南京美食榜单" wide close={() => setOpen(false)}>
            <Catalogue />
          </Dialog>,
          document.body,
        )}
    </>
  )
}
