import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const port = Number(process.env.MASCOT_PREVIEW_PORT || 4180)
const rivePort = Number(process.env.MASCOT_RIVE_PORT || 4181)
const root = new URL('./', import.meta.url)
const compiler = spawn('rive', [fileURLToPath(root), '--headless-serve', '--serve=' + rivePort], {
  stdio: ['ignore', 'inherit', 'inherit'],
})
let compilerError
let preview
compiler.once('error', error => { compilerError = error.message })
compiler.once('exit', code => { compilerError = 'Rive CLI остановлен (' + code + ')' })

async function connectToRive() {
  while (!compilerError) {
    await new Promise(resolve => {
      const connection = new WebSocket('ws://127.0.0.1:' + rivePort)
      connection.binaryType = 'arraybuffer'
      connection.addEventListener('message', ({ data }) => {
        if (!(data instanceof ArrayBuffer) || data.byteLength < 16) return
        const packet = Buffer.from(data)
        // The local Rive CLI player sends a 12-byte RVLK envelope and a
        // four-byte revision before the Rive file in update (5) packets.
        if (packet.toString('ascii', 0, 4) === 'RVLK' &&
            packet.readUInt16LE(6) === 5 &&
            packet.readUInt32LE(8) === packet.length - 12 &&
            packet.toString('ascii', 16, 20) === 'RIVE') {
          preview = packet.subarray(16)
        }
      })
      connection.addEventListener('error', resolve, { once: true })
      connection.addEventListener('close', resolve, { once: true })
    })
    await delay(400)
  }
}
void connectToRive()

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/preview.css', ['preview.css', 'text/css; charset=utf-8']],
  ['/preview.mjs', ['preview.mjs', 'text/javascript; charset=utf-8']],
  ['/runtime.mjs', ['node_modules/@rive-app/canvas-advanced-single/canvas_advanced_single.mjs', 'text/javascript']],
  ['/gsap.min.js', ['../node_modules/gsap/dist/gsap.min.js', 'text/javascript']],
])

const server = createServer(async (req, res) => {
  const request = new URL(req.url, 'http://localhost')
  if (request.pathname === '/preview.riv') {
    if (!preview || compilerError) return res.writeHead(503).end(compilerError || 'Rive собирает сцену')
    return res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'no-store',
    }).end(preview)
  }
  const asset = files.get(request.pathname)
  if (!asset) return res.writeHead(404).end()
  try {
    const body = await readFile(new URL(asset[0], root))
    res.writeHead(200, { 'Content-Type': asset[1] }).end(body)
  } catch {
    res.writeHead(500).end('Проверьте установку зависимостей предпросмотра.')
  }
})

server.listen(port, '127.0.0.1', () => console.log('Предпросмотр DSC: http://127.0.0.1:' + port))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    compiler.kill()
    server.close(() => process.exit())
  })
}
process.on('exit', () => compiler.kill())
