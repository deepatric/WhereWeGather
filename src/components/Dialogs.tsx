import { useEffect, useState, useMemo, useRef, type ReactNode } from 'react'
import { X, Check, ExternalLink, Download, Share2, Copy, Smartphone, ArrowLeft } from 'lucide-react'
import { motion } from 'framer-motion'
import { toDataURL } from 'qrcode'
import { emojis, Face } from './Avatar'
import { llmDefaults } from '../services/llm'
import type { Deployment } from '../services/deployment'
import { renderReport, type ReportData } from '../report/template'
import { shareUrl } from '../report/share'
import type { Member, Settings } from '../types'
import { defaults } from '../constants'

export function Dialog({
  title,
  close,
  wide,
  children,
}: {
  title: string
  close: () => void
  wide?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <motion.div className="dialogBody" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <div className="modalHeading">
          <h2>{title}</h2>
          <button aria-label="关闭" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {children}
      </motion.div>
    </dialog>
  )
}

export function Profile({ member, save }: { member: Member; save: (m: Member) => void }) {
  const [m, set] = useState(member)
  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault()
        save({ ...m, name: m.name.trim() })
      }}
    >
      <label>
        昵称
        <input required maxLength={8} value={m.name} onChange={(e) => set({ ...m, name: e.target.value })} />
      </label>
      <div className="faces">
        {emojis.map((emoji) => (
          <button
            type="button"
            key={emoji}
            onClick={() => set({ ...m, emoji })}
            aria-pressed={m.emoji === emoji}
          >
            <Face emoji={emoji} />
          </button>
        ))}
      </div>
      <button className="primary" disabled={!m.name.trim()}>
        保存成员
      </button>
    </form>
  )
}

export function SettingsPanel({
  initial,
  save,
  deployment,
}: {
  initial: Settings
  save: (s: Settings) => void
  deployment?: Deployment
}) {
  const [s, set] = useState(initial)
  const input = (k: keyof Settings, title: string, placeholder = '', secret = false) => (
    <label>
      {title}
      <input
        value={s[k]}
        type={secret ? 'password' : 'text'}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        maxLength={512}
        onChange={(e) => set({ ...s, [k]: e.target.value })}
      />
    </label>
  )
  const provider = llmDefaults[s.provider]
  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault()
        save({
          ...s,
          city: s.key.trim() || deployment ? s.city.trim().replace(/市$/, '') || '南京' : '南京',
          key: s.key.trim(),
          security: s.security.trim(),
          llmKey: s.llmKey.trim(),
        })
      }}
    >
      <div className="flex items-center justify-between">
        <h3>高德地图 JS API 2.0</h3>
        <a
          className="inline-flex items-center gap-1 text-brand text-xs"
          href="https://console.amap.com/dev/key/app"
          target="_blank"
          rel="noreferrer"
        >
          申请 Web 端 Key <ExternalLink size={13} />
        </a>
      </div>
      {deployment && (
        <p className="siteInfo">
          站点已接入高德实时搜索和路线规划，可直接更换聚会城市。
          {deployment.ai && (
            <>
              报告由{' '}
              {deployment.model === 'deepseek-flash'
                ? 'DeepSeek Flash'
                : deployment.model === 'gpt-5.6-sol'
                  ? 'GPT-5.6 Sol'
                  : 'Cloudflare Workers AI'}{' '}
              辅助撰写，使用至北京时间{' '}
              {new Date(deployment.aiUntil).toLocaleString('zh-CN', {
                timeZone: 'Asia/Shanghai',
                hour12: false,
              })}
              。生成时仅提交集合点、人数、通勤统计与首选场地摘要。
            </>
          )}
        </p>
      )}
      {input('key', 'AMap Key', deployment ? '留空使用站点高德服务' : '留空使用南京演示沙盘', true)}
      {input('security', 'Security JS Code', '与上述 Key 配套的安全密钥', true)}
      {input('city', '聚会城市', '南京')}
      <p className="muted">实时模式将向高德发送搜索内容、出发点和路线请求。个人密钥可选。</p>
      <details open={!!s.llmKey}>
        <summary>
          AI 解读设置{' '}
          <span className="muted">{deployment?.ai ? '选填 · 优先使用个人接口' : '选填 · 默认本地规则'}</span>
        </summary>
        <label>
          服务商
          <select
            value={s.provider}
            onChange={(e) =>
              set({
                ...s,
                provider: e.target.value as Settings['provider'],
                llmKey: '',
                model: '',
                endpoint: '',
              })
            }
          >
            <option value="openai">OpenAI 兼容接口</option>
            <option value="gemini">Gemini</option>
          </select>
        </label>
        {input('endpoint', '接口地址', provider.endpoint)}
        {input('model', '模型名称', provider.model)}
        {input('llmKey', 'LLM API Key', '填写后启用 AI 解读', true)}
        <p className="muted">
          请仅使用可信接口。会发送集合点、出行方式、耗时、换乘和场地摘要。接口需要允许浏览器跨域请求。
        </p>
      </details>
      <p className="muted">密钥只保留在当前标签页的会话中。请勿在公共设备输入长期密钥。</p>
      <div className="modalButtons">
        <button type="button" className="secondary" onClick={() => save(defaults)}>
          清除设置
        </button>
        <button className="primary">
          <Check size={17} />
          保存并应用
        </button>
      </div>
    </form>
  )
}

export function ReportDialog({
  data,
  sharing,
  close,
}: {
  data: ReportData
  sharing: boolean
  close: () => void
}) {
  const [share, setShare] = useState(sharing)
  const [qr, setQr] = useState('')
  const [msg, setMsg] = useState('')
  const link = useMemo(() => {
    try {
      return shareUrl(data, location.href.split('#')[0])
    } catch {
      return ''
    }
  }, [data])
  const html = useMemo(() => renderReport(data), [data])
  const title = '在哪聚 · ' + data.candidate.name + '聚会方案'
  useEffect(() => {
    if (!link) {
      setMsg('无法生成链接，请查看方案书并下载 HTML。')
      return
    }
    if (share)
      toDataURL(link, { width: 460, margin: 3, errorCorrectionLevel: 'L' })
        .then(setQr)
        .catch(() => setMsg('方案内容较多，请复制链接或下载 HTML。'))
  }, [share, link])
  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
    a.download = title + '.html'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 20000)
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setMsg('已复制，可粘贴到微信或 QQ 群。')
    } catch {
      setMsg('请长按或选中下方的链接复制。')
    }
  }
  async function send() {
    try {
      await navigator.share({ title, url: link })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') await copy()
    }
  }
  return (
    <Dialog title={share ? '分享聚会方案' : '聚会方案书'} wide={!share} close={close}>
      {share ? (
        <div className="sharing">
          <h3>
            {data.candidate.name} · {data.members.length} 人局
          </h3>
          {qr && <img src={qr} alt="聚会方案二维码" />}
          <p>微信或 QQ 扫码查看完整方案</p>
          <small>链接内含昵称、出发地名称、通勤时间及场地信息。请仅分享给同行好友。</small>
          <input readOnly aria-label="分享链接" value={link} onFocus={(e) => e.currentTarget.select()} />
          {msg && (
            <p role="status" className="text-brand">
              {msg}
            </p>
          )}
          <div className="modalButtons">
            <button className="primary" disabled={!link} onClick={copy}>
              <Copy size={16} />
              复制链接
            </button>
            {link && typeof navigator.share === 'function' && (
              <button className="secondary" onClick={send}>
                <Smartphone size={16} />
                系统分享
              </button>
            )}
          </div>
          <button className="back" onClick={() => setShare(false)}>
            <ArrowLeft size={14} /> 查看方案书
          </button>
        </div>
      ) : (
        <>
          <iframe title="方案书预览" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={html} />
          <div className="modalButtons actions">
            <button className="secondary" onClick={() => setShare(true)}>
              <Share2 size={17} />
              分享方案
            </button>
            <button className="primary" onClick={download}>
              <Download size={17} />
              下载独立 HTML
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}
