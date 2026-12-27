import { useRef, useState, useEffect, useCallback, useMemo } from 'react'
import {
  Settings2,
  Share2,
  MapPin,
  ChevronDown,
  UsersRound,
  Sparkles,
  ChevronRight,
  LoaderCircle,
  Eye,
  X,
  RefreshCcw,
} from 'lucide-react'
import { MotionConfig } from 'framer-motion'
import type { Member, Plan, Scene, Preference, Settings, Venue, Point, Candidate } from './types'
import { config, defaults } from './constants'
import { connect, demoOnly, effective, publicBase, type Deployment } from './services/deployment'
import { preset, places, demoVenues } from './data/demo'
import { demoPlan, explain, distanceMeters, evaluate } from './engine'
import { loadAMap, geocode, findHubs, getRoutes, nearby, reverse } from './services/amap'
import { generateExplanation } from './services/llm'
import { readShare } from './report/share'
import type { ReportData } from './report/template'
import Editor from './components/Editor'
import { MapStage } from './components/MapStage'
import { Business, Candidates, Commutes, Results, VenueCard } from './components/Results'
import { Dialog, Profile, ReportDialog, SettingsPanel } from './components/Dialogs'

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const initialPlan = demoPlan(preset, 'food', 'fair')
const initialSettings = demoOnly ? defaults : config()
const incoming = readShare(location.hash)
const timestamp = () => new Date().toLocaleString('zh-CN', { hour12: false })

function App() {
  const [personal, setPersonal] = useState(initialSettings)
  const [deployment, setDeployment] = useState<Deployment>()
  const settings = useMemo(() => effective(personal, deployment), [personal, deployment])
  const [sdk, setSdk] = useState<any>()
  const [plan, setPlan] = useState<Plan>(initialPlan)
  const [members, setMembers] = useState(preset)
  const [scene, setScene] = useState<Scene>('food')
  const [pref, setPref] = useState<Preference>('fair')
  const [selected, select] = useState(0)
  const [busy, setBusy] = useState(!incoming && publicBase && !demoOnly ? '连接站点服务' : '')
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [pick, setPick] = useState<string>()
  const [editing, setEditing] = useState<Member>()
  const [venue, setVenue] = useState<Venue>()
  const [modal, setModal] = useState<'settings' | 'details' | 'report' | 'share' | ''>(
    incoming ? 'report' : '',
  )
  const [report, setReport] = useState<ReportData | null>(incoming)
  const [business, setBusiness] = useState(false)
  const [full, setFull] = useState(false)
  const [iteration, setIteration] = useState(0)
  const [panel, setPanel] = useState<'edit' | 'result'>('result')
  const [poi, setPoi] = useState<{ candidate: Candidate; scene: Scene; values: Venue[] }>()
  const [ai, setAI] = useState<{ plan: Plan; candidate: Candidate; value: string[] }>()
  const seq = useRef(0)
  const c = plan.candidates[selected]
  const dirty =
    members !== plan.members || scene !== plan.scene || pref !== plan.preference || (!!sdk && !plan.live)
  const preview = dirty || (!!busy && !plan.live)
  const waiting = plan.live && (poi?.candidate !== c || poi?.scene !== plan.scene)
  const venues = useMemo(
    () => (plan.live ? (waiting ? [] : poi!.values) : demoVenues(c, plan.scene)),
    [plan, c, poi, waiting],
  )
  const generated = ai?.candidate === c && ai.plan === plan
  const explanation = generated ? ai.value : explain(c, plan.members, venues, plan.scene)
  const notify = useCallback((s: string) => setToast(s), [])
  const currentPick = members.find((m) => m.id === pick)
  const mapFailure = useCallback(() => {
    seq.current++
    setSdk(undefined)
    setBusy('')
    setPick(undefined)
    select(0)
    setPlan(initialPlan)
    setMembers(preset)
    setScene('food')
    setPref('fair')
    setError('高德地图初始化失败，已恢复南京演示。请检查密钥和浏览器图形支持。')
  }, [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 3600)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setPick(undefined)
        setFull(false)
        setBusiness(false)
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])
  useEffect(() => {
    if (!plan.live || dirty) return
    let stale = false
    nearby(c, plan.scene, plan.city)
      .then((values) => {
        if (!stale) setPoi({ candidate: c, scene: plan.scene, values })
      })
      .catch(() => {
        if (!stale) {
          setPoi({ candidate: c, scene: plan.scene, values: [] })
          notify('附近检索失败，通勤方案仍可查看')
        }
      })
    return () => {
      stale = true
    }
  }, [c, plan.scene, plan.city, plan.live, notify, dirty])
  useEffect(() => {
    if (!settings.llmKey || !plan.live || dirty || waiting || busy || (incoming && report === incoming))
      return
    let stale = false
    const timer = setTimeout(
      () =>
        generateExplanation(settings, c, plan.members, venues, plan.scene)
          .then((value) => {
            if (!stale) setAI({ plan, candidate: c, value })
          })
          .catch(() => {
            if (!stale) notify('模型暂不可用，已使用本地规则解读')
          }),
      300,
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [settings, c, plan, venues, waiting, notify, busy, dirty])

  function reset() {
    seq.current++
    setAI(undefined)
    setPick(undefined)
    setSdk(undefined)
    setError('')
    setBusy('')
    setPlan(initialPlan)
    setMembers(preset)
    setScene('food')
    setPref('fair')
    select(0)
    notify('已载入南京周末四人局 · 演示模式')
  }
  async function run(options: { settings?: Settings; members?: Member[]; live?: boolean } = {}) {
    const s = options.settings || settings
    const list = options.members || members
    const useLive = options.live ?? !!sdk
    let connected = !!sdk
    const id = ++seq.current
    setError('')
    setBusy(useLive ? '连接高德地图' : '计算通勤时间')
    try {
      const A = useLive ? await loadAMap(s) : null
      if (id !== seq.current) return
      if (A) {
        connected = true
        setSdk(() => A)
      }
      const ready = await Promise.all(
        list.map(async (m) => {
          const q = m.origin.name.trim()
          if (!q) throw new Error('请先填写' + m.name + '的出发地')
          if (m.origin.point[0]) return m
          const origin = useLive
            ? await geocode(q, s.city)
            : places.find((v) => v.name === q) || places.find((v) => v.name === q.replace(/地铁站|站$/, ''))
          if (!origin) throw new Error('演示库未找到“' + q + '”，可从联想列表选择或在地图上点选')
          return { ...m, origin }
        }),
      )
      if (id !== seq.current) return
      let next: Plan
      if (useLive) {
        setBusy('搜索候选商圈')
        const hubs = await findHubs(ready, s.city)
        if (id !== seq.current) return
        let finished = 0
        setBusy('规划通勤路线 0/' + hubs.length)
        const results = await Promise.allSettled(
          hubs.map(async (hub) => {
            try {
              return evaluate(hub, await getRoutes(ready, hub, s.city), pref)
            } finally {
              if (id === seq.current) setBusy('规划通勤路线 ' + ++finished + '/' + hubs.length)
            }
          }),
        )
        if (id !== seq.current) return
        const candidates = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
        const reason = results.find((r) => r.status === 'rejected')?.reason
        if (!candidates.length) throw reason || new Error('暂无全员可达的候选点')
        if (candidates.length < hubs.length) notify('已排除未获得全员路线的候选点')
        candidates.sort((a, b) => a.cost - b.cost)
        next = { members: ready, candidates, live: true, scene, preference: pref, city: s.city }
      } else {
        next = demoPlan(ready, scene, pref)
        await delay(530)
      }
      if (id !== seq.current) return
      setMembers(ready)
      setPlan(next)
      select(0)
      setFull(false)
      setPanel('result')
      setIteration((x) => x + 1)
      if (innerWidth <= 960) window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) {
      if (id !== seq.current) return
      const message = e instanceof Error ? e.message : '计算失败，请检查输入'
      if (useLive && !plan.live && !connected) {
        setError(message + '。当前仍为演示结果，可在 API 设置中重试。')
      } else setError(message)
    } finally {
      if (id === seq.current) setBusy('')
    }
  }
  async function start(input = personal) {
    const id = ++seq.current
    setError('')
    let cloud = deployment
    if (!cloud && publicBase && !demoOnly) {
      setBusy('连接站点服务')
      try {
        cloud = await connect(publicBase)
        if (id !== seq.current) return
        setDeployment(cloud)
      } catch {
        if (id !== seq.current) return
        if (!input.key) {
          setBusy('')
          setError('站点服务暂时无法连接，当前为演示结果。可点击顶部模式重试。')
          return
        }
      }
    }
    const s = effective(input, cloud)
    if (!s.key) {
      setBusy('')
      if (plan.live) reset()
      else notify('设置已保存 · 南京演示模式')
      return
    }
    if (s.city !== '南京' && (!plan.live || s.city !== settings.city)) {
      setBusy('连接高德地图')
      loadAMap(s)
        .then((A) => {
          if (id !== seq.current) return
          setSdk(() => A)
          setMembers(members.map((m) => ({ ...m, origin: { name: '', point: [0, 0] } })))
          setPanel('edit')
          notify('请填写' + s.city + '的出发地，再开始计算')
        })
        .catch(() => {
          if (id === seq.current) setError('高德连接失败，请检查网络或个人 Key')
        })
        .finally(() => {
          if (id === seq.current) setBusy('')
        })
    } else void run({ settings: s, live: true, members: s.city !== settings.city ? preset : members })
  }
  function apply(s: Settings) {
    setModal('')
    setAI(undefined)
    try {
      sessionStorage.setItem('wwg-settings', JSON.stringify(s))
      if (settings.key && (s.key !== personal.key || s.security !== personal.security)) {
        location.reload()
        return
      }
    } catch {
      notify('浏览器禁用了会话存储')
    }
    setPersonal(s)
    void start(s)
  }
  useEffect(() => {
    if (incoming) return
    if (location.hash.startsWith('#plan=')) notify('分享内容不完整或已失效')
    if (settings.key || (publicBase && !demoOnly)) void start()
  }, [])
  function close() {
    if (incoming && report === incoming) {
      history.replaceState(null, '', location.pathname + location.search)
      setReport(null)
      if (settings.key || (publicBase && !demoOnly)) void start()
    }
    setModal('')
    setEditing(undefined)
    setVenue(undefined)
  }
  async function openReport(sharing = false) {
    if (dirty || busy || waiting) {
      notify(dirty ? '设置已变更，请先开始计算' : '数据加载中，请稍后再试')
      if (dirty) setPanel('edit')
      return
    }
    let lines = explanation
    let usedAI = generated
    if (!generated && !writing && (settings.llmKey || (settings.llmProxy && plan.live))) {
      const id = ++seq.current
      setWriting(true)
      try {
        lines = await generateExplanation(settings, c, plan.members, venues, plan.scene)
        if (id !== seq.current) return
        setAI({ plan, candidate: c, value: lines })
        usedAI = true
      } catch {
        if (id !== seq.current) return
        notify('在线解读暂不可用，已用本地规则整理行程')
      } finally {
        if (id === seq.current) setWriting(false)
      }
    }
    setReport({
      members: plan.members,
      scene: plan.scene,
      candidate: c,
      venues,
      explanation: lines,
      ai: usedAI,
      live: plan.live,
      city: plan.city,
      created: timestamp(),
    })
    setModal(sharing ? 'share' : 'report')
  }
  function updatePrefs(value: Preference) {
    setPref(value)
    const candidates = plan.candidates
      .map((h) => evaluate(h, h.routes, value))
      .sort((a, b) => a.cost - b.cost)
    setPlan({ ...plan, preference: value, candidates })
    select(0)
  }
  function chooseScene(value: Scene) {
    setScene(value)
    setPlan({ ...plan, scene: value })
  }
  async function choosePoint(point: Point) {
    if (!pick) return
    setPick(undefined)
    try {
      const nearest = places
        .map((p) => ({ p, d: distanceMeters(p.point, point) }))
        .sort((a, b) => a.d - b.d)[0]
      const origin = sdk
        ? await reverse(point, settings.city)
        : { point, name: nearest.d < 150 ? nearest.p.name : nearest.p.name + '附近', city: '南京' }
      setMembers((prev) => prev.map((m) => (m.id === pick ? { ...m, origin } : m)))
      setPanel('edit')
      notify('出发地已更新 · ' + origin.name)
    } catch {
      setError('地点解析失败，请重新选点')
    }
  }
  const city = sdk ? settings.city : '南京'
  return (
    <MotionConfig reducedMotion="user">
      <main
        className={[
          'app',
          full ? 'expanded' : '',
          pick ? 'choosing' : '',
          panel === 'result' ? 'showResult' : 'showEdit',
        ].join(' ')}
      >
        <header>
          <div className="brand">
            <img src="./logo.svg" alt="" />
            <h1>在哪聚</h1>
            <strong>Where We Gather</strong>
          </div>
          <button className="city" onClick={() => setModal('settings')} title="城市与 API 设置">
            <MapPin size={16} />
            {city}市<ChevronDown size={13} />
          </button>
          <button
            className={'mode ' + (sdk ? 'online' : '')}
            disabled={!!busy}
            title={
              !sdk && (settings.key || (publicBase && !demoOnly)) ? '点击连接高德实时地图' : '城市与 API 设置'
            }
            onClick={() =>
              !sdk && (settings.key || (publicBase && !demoOnly)) ? void start() : setModal('settings')
            }
          >
            <i />
            {sdk ? '高德实时' : busy && (settings.key || (publicBase && !demoOnly)) ? '连接中' : '演示沙盘'}
          </button>
          <div className="spacer" />
          <button
            aria-label="商业模式透视"
            title="商业模式透视"
            className="inspector"
            role="switch"
            aria-checked={business}
            onClick={() => setBusiness(!business)}
          >
            <Eye size={16} />
            <span>商业透视</span>
            <i />
          </button>
          <button className="settings" aria-label="API 设置" onClick={() => setModal('settings')}>
            <Settings2 size={17} />
            <span>API 设置</span>
          </button>
          <button className="share" aria-label="分享方案" onClick={() => openReport(true)}>
            <Share2 size={16} />
            <span>分享</span>
          </button>
        </header>
        <div className="workspace">
          <MapStage
            plan={plan}
            members={members}
            selected={selected}
            sdk={sdk}
            onFailure={mapFailure}
            city={city}
            iteration={iteration}
            venues={venues}
            onVenue={setVenue}
            onPoint={choosePoint}
            pick={currentPick}
            cancel={() => setPick(undefined)}
            onDetails={() => setModal('details')}
            full={full}
            expand={() => setFull(!full)}
          />
          <div className="leftRail">
            <fieldset disabled={!!busy && !(sdk && !plan.live)}>
              <Editor
                members={members}
                scene={scene}
                pref={pref}
                city={city}
                busy={busy}
                live={!!sdk}
                onMembers={(list) => {
                  if (busy) {
                    seq.current++
                    setBusy('')
                  }
                  setMembers(list)
                  setError('')
                }}
                onScene={(s) => {
                  if (busy) {
                    seq.current++
                    setBusy('')
                  }
                  chooseScene(s)
                }}
                onPref={(v) => {
                  if (busy) {
                    seq.current++
                    setBusy('')
                  }
                  updatePrefs(v)
                }}
                onEdit={setEditing}
                onPick={(id) => {
                  if (busy) {
                    seq.current++
                    setBusy('')
                  }
                  setPick(id)
                }}
                onRun={() => run()}
                onDemo={reset}
              />
            </fieldset>
          </div>
          <div className="rightRail">
            {preview ? (
              <div role="status" className="card preparing">
                <h2>
                  {busy ? <LoaderCircle className="animate-spin" /> : <MapPin />}
                  {busy || '确认大家的出发点'}
                </h2>
                <p>
                  {busy
                    ? '正在为大家寻找全员可达的集合点。'
                    : '选好地点后，点击开始计算，查看新路线和沿途好去处。'}
                </p>
                {members.map((m) => (
                  <div key={m.id}>
                    <b style={{ color: m.color }}>
                      {m.emoji} {m.name}
                    </b>
                    <span>{m.origin.name || '待选择'}</span>
                  </div>
                ))}
              </div>
            ) : (
              <Results
                plan={plan}
                selected={selected}
                venues={venues}
                explanation={explanation}
                loading={waiting}
                ai={generated}
                report={() => openReport()}
                details={() => setModal('details')}
                venue={setVenue}
              />
            )}
          </div>
          {!preview && (
            <Candidates
              plan={plan}
              selected={selected}
              onSelect={(i) => {
                select(i)
                setPanel('result')
              }}
            />
          )}
          <div className="mobileSwitch">
            <button aria-pressed={panel === 'edit'} onClick={() => setPanel('edit')}>
              <UsersRound size={15} />
              成员与偏好
            </button>
            <button aria-pressed={panel === 'result'} onClick={() => setPanel('result')}>
              <Sparkles size={15} />
              聚会推荐
            </button>
          </div>
          {!preview && business && (
            <Business plan={plan} c={c} venues={venues} close={() => setBusiness(false)} />
          )}
          {(busy || error || dirty) && !pick && (
            <div className={'notice ' + (error ? 'danger' : '')}>
              {busy ? (
                <>
                  <LoaderCircle size={17} className="animate-spin" />
                  {busy}
                  <button
                    title="取消计算"
                    onClick={() => {
                      seq.current++
                      setBusy('')
                    }}
                  >
                    <X size={16} />
                  </button>
                </>
              ) : error ? (
                <>
                  {error}
                  <button title="关闭提示" onClick={() => setError('')}>
                    <X size={16} />
                  </button>
                </>
              ) : (
                <button onClick={() => run()}>
                  <RefreshCcw size={14} />
                  出发信息已变更，重新计算
                  <ChevronRight size={15} />
                </button>
              )}
            </div>
          )}
        </div>
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
        {editing && (
          <Dialog title="编辑成员" close={close}>
            <Profile
              member={editing}
              save={(m) => {
                setMembers(members.map((x) => (x.id === m.id ? m : x)))
                close()
              }}
            />
          </Dialog>
        )}
        {modal === 'settings' && (
          <Dialog title="API 设置" close={close}>
            <SettingsPanel initial={personal} deployment={deployment} save={apply} />
          </Dialog>
        )}
        {modal === 'details' && (
          <Dialog title={c.name + ' · 通勤明细'} close={close}>
            <Commutes plan={plan} c={c} explanation={explanation} />
          </Dialog>
        )}
        {venue && (
          <Dialog title={venue.name} close={close}>
            <VenueCard v={venue} plan={plan} />
          </Dialog>
        )}
        {writing && (
          <Dialog
            title="正在写聚会邀请"
            close={() => {
              seq.current++
              setWriting(false)
            }}
          >
            <div className="writing">
              <LoaderCircle className="animate-spin" /> 正在整理集合时间、步行路线和到店建议…
            </div>
          </Dialog>
        )}
        {(modal === 'report' || modal === 'share') && report && (
          <ReportDialog data={report} sharing={modal === 'share'} close={close} />
        )}
      </main>
    </MotionConfig>
  )
}
export default App
