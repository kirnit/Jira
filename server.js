import { createServer } from 'node:http'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { createMaterialsStore, serveMaterials } from './src/materials-api.js'

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/src/app.js', ['src/app.js', 'text/javascript']],
  ['/src/interactions.js', ['src/interactions.js', 'text/javascript']],
  ['/src/mascot.js', ['src/mascot.js', 'text/javascript']],
  ['/vendor/rive-canvas.mjs', ['node_modules/@rive-app/canvas-advanced-single/canvas_advanced_single.mjs', 'text/javascript']],
  ['/vendor/gsap.min.js', ['node_modules/gsap/dist/gsap.min.js', 'text/javascript']],
  ['/src/board.js', ['src/board.js', 'text/javascript']],
  ['/src/demo.js', ['src/demo.js', 'text/javascript']],
  ['/src/styles.css', ['src/styles.css', 'text/css']],
  ['/src/project-editors.css', ['src/project-editors.css', 'text/css']],
  ['/assets/club-cat-idle.png', ['assets/club-cat-idle.png', 'image/png']],
  ['/assets/club-cat.riv', ['assets/club-cat.riv', 'application/octet-stream']],
])

const pageSecurity = "default-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

const port = Number(process.env.PORT ?? 3000)
const materialsPath = process.env.DSC_MATERIALS_DB ?? fileURLToPath(new URL('./.data/materials.sqlite', import.meta.url))
if (materialsPath !== ':memory:') await mkdir(dirname(materialsPath), { recursive: true })
const materials = createMaterialsStore(materialsPath)
let editorBundle
function loadEditorBundle() {
  editorBundle ??= build({
    entryPoints: [fileURLToPath(new URL('./src/materials.js', import.meta.url))],
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
  }).then(({ outputFiles }) => outputFiles[0].contents).catch(error => {
    editorBundle = undefined
    throw error
  })
  return editorBundle
}

createServer(async (request, response) => {
  const path = request.url.split('?')[0]
  if (path === '/api/materials') return serveMaterials(request, response, materials)
  const isEditor = path === '/src/project-editors.js'
  const asset = isEditor ? [null, 'text/javascript'] : assets.get(path)
  if (!asset || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end()
    return
  }

  const [file, type] = asset
  try {
    const body = isEditor ? await loadEditorBundle() : await readFile(new URL(file, import.meta.url))
    response.writeHead(200, {
      'Content-Type': type.startsWith('image/') || type === 'application/octet-stream' ? type : type + '; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': path === '/' ? pageSecurity + "; script-src 'self' 'wasm-unsafe-eval'" : pageSecurity,
    }).end(request.method === 'HEAD' ? undefined : body)
  } catch {
    response.writeHead(500).end('Ошибка чтения файла')
  }
}).listen(port, '127.0.0.1', () => {
  console.log('Доска доступна по адресу http://127.0.0.1:' + port)
})
