// Run after npm ci. Read tracked working-tree files so the ZIP and its build always match.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync, zipSync } from 'fflate'

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const output = join(root, '参赛材料', '02-在哪聚-可运行作品.zip')
const temporary = realpathSync(tmpdir())
const work = mkdtempSync(join(temporary, 'wwg-package-'))
const source = join(work, 'source')
const unpacked = join(work, 'unpacked')
const entries = Object.create(null)
const files = new Set([
  '.gitattributes',
  '.github/workflows/pages.yml',
  '.gitignore',
  '.prettierrc.json',
  'README.md',
  'index.html',
  'package.json',
  'package-lock.json',
  'postcss.config.js',
  'tailwind.config.js',
  'tsconfig.json',
  'vite.config.ts',
  'wrangler.jsonc',
  'gateway/edge/_worker.js',
  'gateway/wrangler.jsonc',
  'public/emoji/LICENSE',
  'public/logo.svg',
  'public/nanjing.html',
  'src/data/map.json',
  'src/data/metroPaths.json',
])
const allowed = [
  /^src\/(?:[\w-]+\/)*[\w.-]+\.(?:tsx?|css)$/,
  /^server\/[\w-]+\.ts$/,
  /^tests\/[\w.-]+\.test\.ts$/,
  /^public\/(?:images\/[\w-]+\.webp|emoji\/[\w-]+\.png)$/,
  /^scripts\/(?:build_(?:map|metro)\.py|(?:live-|provider-)?smoke\.mjs)$/,
  /^docs\/(?:(?:deployment|leaderboard|map|photos)\.md|(?:desktop|experience|mobile)\.png)$/,
]

function save(path, bytes) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
}

function readPublic(path) {
  const full = join(root, path)
  assert(lstatSync(full).isFile() && realpathSync(full) === full, `拒绝链接或非普通文件 ${path}`)
  const bytes = readFileSync(full)
  if (!/\.(?:png|webp)$/.test(path)) {
    // Fail closed without showing a matching line or value.
    const credential =
      /-----BEGIN [\w ]*PRIVATE KEY-----|(?:sk-|ghp_|github_pat_)[A-Za-z0-9_-]{24,}|\b(?:AMAP_KEY|AMAP_SECURITY_CODE|securityJsCode|llmKey|key)\b["']?\s*[:=]\s*["'][0-9a-f]{32}["']/i
    assert(!credential.test(bytes.toString()), `请检查可能含凭据的文件 ${path}`)
  }
  return bytes
}

function stage() {
  const tracked = execFileSync('git', ['ls-files', '-z', '--cached'], { cwd: root, encoding: 'utf8' })
  for (const name of tracked.split('\0')) {
    if (!files.has(name) && !allowed.some((rule) => rule.test(name))) continue
    const bytes = readPublic(name)
    entries['source/' + name] = bytes
    save(join(source, name), bytes)
  }
  for (const name of files) assert(entries['source/' + name], `缺少已跟踪文件 ${name}`)
  entries['start.mjs'] = readPublic('docs/competition/start.mjs')
  entries['01-安装与操作说明.txt'] = asText(readPublic('docs/competition/安装与操作说明.txt').toString())
}

function asText(content) {
  return Buffer.from('\uFEFF' + content.trim().replace(/\r?\n/g, '\r\n') + '\r\n')
}

function notices() {
  const result = [
    '在哪聚 · Where We Gather    第三方许可与数据来源',
    '南京示意底图及轨道数据 © OpenStreetMap contributors\n' +
      'https://www.openstreetmap.org/copyright\n' +
      '衍生数据库依 Open Database License 1.0 发布，见 https://opendatacommons.org/licenses/odbl/1-0/\n' +
      '数据随包提供于 source/src/data/map.json 与 metroPaths.json。加工说明见 source/docs/map.md。',
    '场景图片采用 Unsplash License，见 https://unsplash.com/license 。图片来源见 source/docs/photos.md。\n' +
      '榜单样本与资料出处见 source/docs/leaderboard.md。高德在线服务受服务提供方条款约束。',
    'Microsoft Fluent Emoji · https://github.com/microsoft/fluentui-emoji\n' +
      entries['source/public/emoji/LICENSE'].toString().trim(),
    '以下列出运行时依赖及相关构建组件的第三方声明。版本与依赖关系见 source/package-lock.json。',
  ]
  const { packages } = JSON.parse(entries['source/package-lock.json'].toString())
  for (const [dir, meta] of Object.entries(packages)) {
    if (!dir || (meta.dev && !['node_modules/tailwindcss', 'node_modules/vite'].includes(dir))) continue
    const directory = join(source, dir)
    const licenses = readdirSync(directory).filter((name) => /^(?:licen[sc]e|copyright|notice)/i.test(name))
    assert(licenses.length, `缺少第三方许可 ${dir}`)
    result.push(
      [
        `${dir.split('node_modules/').pop()}@${meta.version} · ${meta.license}`,
        ...licenses.map((file) => readFileSync(join(directory, file), 'utf8').trim()),
      ].join('\n'),
    )
  }
  return asText(result.join('\n\n' + '─'.repeat(60) + '\n\n'))
}

function run(command) {
  // The staged tree has no .env or .npmrc. Discard inherited Vite overrides too.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^VITE_/i.test(key)))
  const result = spawnSync(command, {
    cwd: source,
    stdio: 'inherit',
    shell: true,
    env,
  })
  if (result.error) throw result.error
  assert.equal(result.status, 0, command)
}

async function verify(bytes) {
  const archive = unzipSync(bytes)
  assert.equal(Object.keys(archive).length, Object.keys(entries).length)
  for (const [file, original] of Object.entries(entries)) {
    assert(Buffer.from(archive[file]).equals(original), `校验失败 ${file}`)
    save(join(unpacked, file), archive[file])
  }
  const child = spawn(process.execPath, ['start.mjs', '0'], {
    cwd: unpacked,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  try {
    let text = ''
    for await (const chunk of child.stdout) {
      text += chunk
      if (text.includes('?demo=1')) break
    }
    const url = text.match(/http:\/\/127\.0\.0\.1:\d+\/\?demo=1/)?.[0]
    assert(url, '启动器未返回演示网址')
    const html = await (await fetch(url)).text()
    assert(html.includes('id="root"') && html.includes('./assets/'), '首页异常')
    for (const name of Object.keys(archive)) {
      if (!name.startsWith('app/') || name.endsWith('/LICENSE')) continue
      const res = await fetch(new URL(name.slice(4), url))
      assert(res.ok && Buffer.from(await res.arrayBuffer()).equals(entries[name]), `静态资源异常 ${name}`)
    }
    for (const path of ['/source/package.json', '/.env', '/start.mjs']) {
      assert.equal((await fetch(new URL(path, url))).status, 404, path)
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const ended = once(child, 'exit')
      child.kill()
      await ended
    }
  }
}

try {
  stage()
  run('npm ci --include=dev --prefer-offline --no-audit --no-fund')
  run('npm test')
  run('npm run build')
  entries['THIRD-PARTY-NOTICES.txt'] = notices()
  const dist = join(source, 'dist')
  for (const path of readdirSync(dist, { recursive: true })) {
    const full = join(dist, path)
    if (lstatSync(full).isDirectory()) continue
    const file = path.split(sep).join('/')
    assert(
      lstatSync(full).isFile() &&
        (file === 'index.html' ||
          /^assets\/[\w.-]+\.(?:js|css|woff2)$/.test(file) ||
          /^assets\/(?:map|metroPaths)-[\w-]+\.json$/.test(file) ||
          entries['source/public/' + file]),
      `请检查构建产物 ${file}`,
    )
    entries['app/' + file] = readFileSync(full)
  }
  const zip = zipSync(entries, { level: 7 })
  await verify(zip)
  const pending = output + '.tmp'
  save(pending, zip)
  renameSync(pending, output)
  console.log(
    `已校验 ${Object.keys(entries).length} 个文件及本机启动器，${(zip.length / 1048576).toFixed(2)} MiB\n${output}`,
  )
} finally {
  assert(dirname(realpathSync(work)) === temporary && basename(work).startsWith('wwg-package-'))
  rmSync(work, { recursive: true, force: true, maxRetries: 3 })
}
