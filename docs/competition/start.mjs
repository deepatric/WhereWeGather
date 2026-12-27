// Self-contained launcher shipped next to app/ in the competition ZIP.
import { createServer } from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { extname, join, sep } from 'node:path'

const root = await realpath(new URL('./app/', import.meta.url))
const host = '127.0.0.1'
const port = Number(process.argv[2] ?? 4175)
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('请指定有效端口，例如 node start.mjs 4190')
  process.exit(1)
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

const server = createServer(async (req, res) => {
  if (req.headers.host !== host + ':' + server.address().port) return res.writeHead(403).end()
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
  const path = req.url.split('?')[0]
  const file = path === '/' ? '/index.html' : path
  const type = types[extname(file)]
  if (!type || !/^\/(?:[\w-]+\/)*[\w.-]+$/.test(file)) return res.writeHead(404).end()
  try {
    const full = await realpath(join(root, file))
    if (!full.startsWith(root + sep)) return res.writeHead(403).end()
    const body = await readFile(full)
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  } catch {
    res.writeHead(404).end()
  }
})

server.on('error', (error) => {
  console.error(
    error.code === 'EADDRINUSE' ? '端口已占用。请换用 node start.mjs 4190 或其他空闲端口。' : error.message,
  )
  process.exitCode = 1
})
server.listen(port, host, () => {
  console.log('在哪聚 · 南京四人局')
  console.log(`http://${host}:${server.address().port}/?demo=1`)
  console.log('请在本机浏览器中打开上方网址。按 Ctrl+C 停止。')
})
