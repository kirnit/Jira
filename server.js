import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/src/app.js', ['src/app.js', 'text/javascript']],
  ['/src/board.js', ['src/board.js', 'text/javascript']],
  ['/src/demo.js', ['src/demo.js', 'text/javascript']],
  ['/src/flow.js', ['src/flow.js', 'text/javascript']],
  ['/src/styles.css', ['src/styles.css', 'text/css']],
  ['/src/cat.png', ['src/cat.png', 'image/png']],
])

const port = Number(process.env.PORT ?? 3000)
createServer(async (request, response) => {
  const path = request.url.split('?')[0]
  const asset = assets.get(path)
  if (!asset || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end()
    return
  }

  const [file, type] = asset
  try {
    const body = await readFile(new URL(file, import.meta.url))
    response.writeHead(200, {
      'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    }).end(request.method === 'HEAD' ? undefined : body)
  } catch {
    response.writeHead(500).end('Ошибка чтения файла')
  }
}).listen(port, '127.0.0.1', () => {
  console.log('Доска доступна по адресу http://127.0.0.1:' + port)
})
