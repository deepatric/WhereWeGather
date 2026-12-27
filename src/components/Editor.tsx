import { useState, useEffect, useRef } from 'react'
import {
  Plus,
  X,
  UsersRound,
  ChevronDown,
  MapPin,
  Dice5,
  SlidersHorizontal,
  LocateFixed,
  LoaderCircle,
  ArrowRight,
  PartyPopper,
  Zap,
} from 'lucide-react'
import { keys, modes, preferences, scenes } from '../constants'
import { places } from '../data/demo'
import { suggest } from '../services/amap'
import type { Member, Scene, Preference, Place, Mode } from '../types'
import { Avatar, newMember } from './Avatar'

interface Props {
  members: Member[]
  scene: Scene
  pref: Preference
  city: string
  live: boolean
  busy: string
  onMembers: (members: Member[]) => void
  onScene: (scene: Scene) => void
  onPref: (pref: Preference) => void
  onEdit: (member: Member) => void
  onPick: (id: string) => void
  onRun: () => void
  onDemo: () => void
}
function Origin({
  member,
  city,
  live,
  onChange,
  onPick,
}: {
  member: Member
  city: string
  live: boolean
  onChange: (v: Place) => void
  onPick: () => void
}) {
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<Place[]>([])
  const [active, setActive] = useState(-1)
  const [tip, setTip] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const value = member.origin.name
  useEffect(() => {
    if (!value) input.current?.focus()
  }, [])
  useEffect(() => {
    if (!open) return
    let stale = false
    setActive(-1)
    const q = value.trim()
    if (live && q) {
      setOptions([])
      setTip('正在搜索' + city + '的地点…')
      const handle = setTimeout(
        () =>
          suggest(q, city)
            .then((items) => {
              if (!stale) {
                setOptions(items.slice(0, 5))
                setTip('没有建议，可直接计算尝试解析地址')
              }
            })
            .catch(() => {
              if (!stale) setTip('联想暂不可用，可点选地图')
            }),
        250,
      )
      return () => {
        stale = true
        clearTimeout(handle)
      }
    }
    setOptions(live ? [] : places.filter((p) => p.name.includes(q) || p.address?.includes(q)).slice(0, 5))
    setTip(live ? '输入地址或在地图上点选' : '演示地点有限，试试在地图上点选')
  }, [open, city, live, value])
  function choose(p: Place) {
    onChange(p)
    setOpen(false)
    input.current?.blur()
  }
  return (
    <div className="origin">
      <button title="地图选点" aria-label={member.name + '地图选点'} onClick={onPick}>
        <MapPin size={14} strokeWidth={2.5} color={member.color} />
      </button>
      <input
        ref={input}
        value={value}
        aria-label={member.name + '出发地'}
        placeholder={live ? '高德搜索出发地' : '输入出发地'}
        maxLength={70}
        onFocus={(e) => {
          setOpen(true)
          e.currentTarget.select()
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setOpen(true)
          onChange({ name: e.target.value, point: [0, 0] })
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') input.current?.blur()
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((n) => Math.min(n + 1, options.length - 1))
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((n) => Math.max(n - 1, 0))
          }
          if (e.key === 'Enter') {
            const p = options[Math.max(0, active)]
            if (p) choose(p)
            else input.current?.blur()
          }
        }}
      />
      {open && (
        <div className="suggestions" onMouseDown={(e) => e.preventDefault()}>
          {live && <small className="searchLabel">高德搜索 · {city}</small>}
          {options.map((p, i) => (
            <button key={p.name + i} onClick={() => choose(p)} className={active === i ? 'current' : ''}>
              <MapPin size={15} />
              <span>
                {p.name}
                <small>{p.address}</small>
              </span>
            </button>
          ))}
          {!options.length && <p>{tip}</p>}
          <button
            className="pick"
            onClick={() => {
              setOpen(false)
              onPick()
            }}
          >
            <LocateFixed size={15} /> 在地图上选点
          </button>
        </div>
      )}
    </div>
  )
}

export default function Editor(p: Props) {
  const update = (i: number, changes: Partial<Member>) =>
    p.onMembers(p.members.map((m, k) => (k === i ? { ...m, ...changes } : m)))
  return (
    <div className="editor card">
      <div className="sectionHeading">
        <h2>
          <UsersRound />
          出发成员 <small>{p.members.length}/6</small>
        </h2>
        <button className="demoBtn" onClick={p.onDemo} title="一键填入南京周末四人局">
          <Dice5 size={16} />
          演示场景
        </button>
      </div>
      <div className="members">
        {p.members.map((m, i) => {
          const Travel = modes[m.mode].Icon
          return (
            <div className="person" key={m.id}>
              <button title="编辑昵称和头像" aria-label={'编辑' + m.name} onClick={() => p.onEdit(m)}>
                <Avatar member={m} />
              </button>
              <div className="namePlace">
                <button onClick={() => p.onEdit(m)}>{m.name}</button>
                <Origin
                  member={m}
                  city={p.city}
                  live={p.live}
                  onPick={() => p.onPick(m.id)}
                  onChange={(origin) => update(i, { origin })}
                />
              </div>
              <label className="travel">
                <Travel size={15} />
                {modes[m.mode].name}
                <ChevronDown size={12} />
                <select
                  value={m.mode}
                  aria-label={m.name + '出行方式'}
                  onChange={(e) => update(i, { mode: e.target.value as Mode })}
                >
                  {keys(modes).map((x) => (
                    <option key={x} value={x}>
                      {x === 'transit' ? '公共交通' : modes[x].name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="remove"
                disabled={p.members.length <= 2}
                title={'移除' + m.name}
                onClick={() => p.onMembers(p.members.filter((x) => x !== m))}
              >
                <X size={15} />
              </button>
            </div>
          )
        })}
      </div>
      {p.members.length < 6 && (
        <button className="addMember" onClick={() => p.onMembers([...p.members, newMember(p.members)])}>
          <Plus size={17} />
          添加成员
        </button>
      )}
      <hr />
      <h2>
        <PartyPopper />
        聚会场景
      </h2>
      <div className="chips">
        {keys(scenes).map((k) => (
          <button key={k} aria-pressed={p.scene === k} onClick={() => p.onScene(k)}>
            <span>{scenes[k][0]}</span>
            {scenes[k][1]}
          </button>
        ))}
      </div>
      <h2>
        <SlidersHorizontal />
        决策偏好
      </h2>
      <div className="prefs">
        {keys(preferences).map((k) => {
          const { Icon, name, info } = preferences[k]
          return (
            <button key={k} title={info} aria-pressed={p.pref === k} onClick={() => p.onPref(k)}>
              <Icon size={15} />
              {name}
            </button>
          )
        })}
      </div>
      <button className="primary calculate" disabled={!!p.busy} onClick={p.onRun}>
        {p.busy ? <LoaderCircle className="animate-spin" /> : <Zap fill="currentColor" size={19} />}{' '}
        {p.busy || '开始计算'}
        {!p.busy && <ArrowRight size={18} />}
      </button>
    </div>
  )
}
