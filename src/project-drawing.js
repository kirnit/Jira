import { ActiveSelection, Canvas, Ellipse, FabricObject, Line, PencilBrush, Point, Polyline, Rect, Textbox, util } from 'fabric'
import { EraserBrush } from '@erase2d/fabric'
import { control } from './editor-controls.js'

const tools = {
  select: 'Выделение', pan: 'Перемещение по полотну', pen: 'Карандаш', erase: 'Ластик',
  line: 'Линия', arrow: 'Стрелка', rect: 'Прямоугольник', ellipse: 'Эллипс', text: 'Текст', sticky: 'Стикер',
}
const shapeTools = ['line', 'arrow', 'rect', 'ellipse']
const viewTools = ['select', 'pan']
const historyLimit = 40
FabricObject.customProperties = [...new Set([...FabricObject.customProperties, 'editorRole', 'erasable'])]

const toolButtons = names => names.map(name => control(name, tools[name], name, 'aria-pressed="false"')).join('')

export function drawingMarkup() {
  return `<div class="editor-toolbar drawing-toolbar" role="group" aria-label="Инструменты рисования">
    <div class="editor-tools">${toolButtons(['select', 'pan', 'pen', 'erase'])}</div>
    <div class="editor-tools">${toolButtons(['line', 'arrow', 'rect', 'ellipse', 'text', 'sticky'])}</div>
    <div class="editor-tools editor-colors">
      <label title="Цвет заливки">Заливка<input type="color" name="fill" value="#f6dcb9"></label>
      <label title="Цвет обводки">Контур<input type="color" name="stroke" value="#81451f"></label>
      <label title="Толщина линии">Линия<select name="strokeWidth" aria-label="Толщина линии">
        <option value="1">1</option><option value="2">2</option><option value="3" selected>3</option><option value="5">5</option><option value="8">8</option><option value="12">12</option>
      </select></label>
    </div>
    <div class="editor-tools">
      ${control('copy', 'Копировать выделенное')}${control('delete', 'Удалить выделенное')}
      ${control('undo', 'Отменить действие')}${control('redo', 'Повторить действие')}
    </div>
  </div>
  <div class="drawing-stage">
    <div class="drawing-surface"><canvas aria-label="Рисовальное полотно проекта"></canvas></div>
    <p class="drawing-hint" aria-hidden="true">Выберите карандаш или фигуру</p>
    <div class="editor-zoom" role="group" aria-label="Масштаб полотна">
      ${control('zoomOut', 'Уменьшить масштаб', 'minus')}
      <button class="editor-button zoom-value" type="button" data-editor-action="reset" title="Сбросить вид" aria-label="Сбросить вид">100%</button>
      ${control('zoomIn', 'Увеличить масштаб', 'plus')}
      ${control('fit', 'Вписать рисунок в полотно')}
    </div>
  </div>`
}

const colors = { ink: '#3e291c', accent: '#c85c17' }

function makeShape(tool, start, end, paint) {
  paint = { ...paint, editorRole: tool }
  const box = {
    left: Math.min(start.x, end.x), top: Math.min(start.y, end.y),
    originX: 'left', originY: 'top',
  }
  const width = Math.abs(start.x - end.x)
  const height = Math.abs(start.y - end.y)
  if (tool === 'rect') return new Rect({ ...paint, ...box, width, height, rx: 4, ry: 4 })
  if (tool === 'ellipse') return new Ellipse({ ...paint, ...box, rx: width / 2, ry: height / 2 })
  if (tool === 'line') return new Line([start.x, start.y, end.x, end.y], { ...paint, fill: null, strokeLineCap: 'round' })

  const angle = Math.atan2(end.y - start.y, end.x - start.x)
  const length = Math.min(20, Math.hypot(width, height) * .35)
  const tip = turn => new Point(
    end.x - length * Math.cos(angle + turn),
    end.y - length * Math.sin(angle + turn),
  )
  return new Polyline([start, end, tip(Math.PI / 6), end, tip(-Math.PI / 6)], {
    ...paint, fill: null, strokeLineCap: 'round', strokeLineJoin: 'round',
  })
}

export function mountDrawing(panel, storage, signal, initialEditable) {
  const surface = panel.querySelector('.drawing-surface')
  const hint = panel.querySelector('.drawing-hint')
  const toolbar = panel.querySelector('.drawing-toolbar')
  const fill = panel.querySelector('[name=fill]')
  const stroke = panel.querySelector('[name=stroke]')
  const weight = panel.querySelector('[name=strokeWidth]')
  const findButton = action => panel.querySelector(`[data-editor-action="${action}"]`)
  const canvas = new Canvas(surface.querySelector('canvas'), {
    enablePointerEvents: true, preserveObjectStacking: true, selectionColor: '#f3a15624',
    selectionBorderColor: colors.accent,
  })
  const focusTarget = canvas.upperCanvasEl
  focusTarget.tabIndex = 0
  focusTarget.setAttribute('aria-label', 'Рисовальное полотно проекта')
  const pencil = new PencilBrush(canvas)
  const eraser = new EraserBrush(canvas)
  let tool = 'select'
  let editable = initialEditable
  let busy = false
  let destroyed = false
  let gesture
  let preview
  let clipboard = []
  let history = [JSON.stringify({ objects: [] })]
  let current = 0
  let loadError = false

  const paint = () => ({ fill: fill.value, stroke: stroke.value, strokeWidth: Number(weight.value), strokeUniform: true, erasable: true })
  const frame = () => JSON.stringify(canvas.toObject())
  function updateControls() {
    const active = canvas.getActiveObjects().length > 0
    const blocked = !editable || busy || loadError
    for (const [name, label] of Object.entries(tools)) {
      const button = findButton(name)
      button.disabled = busy || (!viewTools.includes(name) && blocked)
      button.setAttribute('aria-pressed', String(name === tool))
      button.title = label
    }
    findButton('undo').disabled = blocked || current === 0
    findButton('redo').disabled = blocked || current === history.length - 1
    findButton('copy').disabled = blocked || !active
    findButton('delete').disabled = blocked || !active
    findButton('fit').disabled = busy || !canvas.getObjects().length
    fill.disabled = stroke.disabled = weight.disabled = blocked
    hint.hidden = canvas.getObjects().length > 0 || !editable || busy || tool !== 'select'
  }
  function applyTool() {
    canvas.selection = editable && !busy && tool === 'select'
    canvas.skipTargetFind = !canvas.selection
    canvas.isDrawingMode = editable && !busy && ['pen', 'erase'].includes(tool)
    canvas.freeDrawingBrush = tool === 'erase' ? eraser : pencil
    pencil.color = stroke.value
    pencil.width = Number(weight.value)
    eraser.width = Math.max(12, Number(weight.value) * 4)
    canvas.defaultCursor = tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair'
    updateControls()
  }
  function selectTool(next) {
    if (canvas.getActiveObject()?.isEditing) canvas.getActiveObject().exitEditing()
    if (next !== 'select') {
      canvas.discardActiveObject()
      canvas.requestRenderAll()
    }
    tool = next
    applyTool()
  }
  function save() {
    storage.queue({ scene: JSON.parse(history[current]), view: [...canvas.viewportTransform] })
  }
  function record() {
    if (loadError || destroyed) return
    const snapshot = frame()
    if (snapshot === history[current]) {
      updateControls()
      return
    }
    history.splice(current + 1)
    history.push(snapshot)
    if (history.length > historyLimit) history.shift()
    current = history.length - 1
    save()
    updateControls()
  }
  async function restore(index) {
    if (busy || index < 0 || index >= history.length) return
    busy = true
    applyTool()
    try {
      await canvas.loadFromJSON(history[index], undefined, { signal })
      if (destroyed) return
      current = index
      canvas.requestRenderAll()
      save()
    } catch (error) {
      if (!destroyed) storage.report('Не удалось восстановить действие')
    } finally {
      if (!destroyed) {
        busy = false
        applyTool()
      }
    }
  }

  function changeZoom(next, point = new Point(canvas.width / 2, canvas.height / 2)) {
    const zoom = Math.min(4, Math.max(.25, next))
    canvas.zoomToPoint(point, zoom)
    findButton('reset').textContent = Math.round(100 * zoom) + '%'
    if (editable && !loadError && !busy) save()
  }
  function resetView() {
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0])
    changeZoom(1)
  }
  function fitContent() {
    const bounds = canvas.getObjects().map(object => object.getBoundingRect())
    if (!bounds.length) return
    const left = Math.min(...bounds.map(box => box.left))
    const right = Math.max(...bounds.map(box => box.left + box.width))
    const top = Math.min(...bounds.map(box => box.top))
    const bottom = Math.max(...bounds.map(box => box.top + box.height))
    const zoom = Math.max(.25, Math.min(1, (canvas.width - 40) / (right - left || 1), (canvas.height - 65) / (bottom - top || 1)))
    canvas.setViewportTransform([zoom, 0, 0, zoom,
      (canvas.width - (left + right) * zoom) / 2, (canvas.height - (top + bottom) * zoom) / 2,
    ])
    findButton('reset').textContent = Math.round(100 * zoom) + '%'
    if (editable && !loadError && !busy) save()
  }

  async function copySelection(paste = true) {
    if (!editable || busy || loadError) return
    const active = canvas.getActiveObjects()
    if (!active.length && !paste) return
    busy = true
    canvas.discardActiveObject()
    applyTool()
    try {
      if (active.length) clipboard = active.map(object => object.toObject())
      if (!paste) {
        if (active.length === 1) canvas.setActiveObject(active[0])
        else if (active.length) canvas.setActiveObject(new ActiveSelection(active, { canvas }))
        canvas.requestRenderAll()
        return
      }
      await pasteSelection()
    } finally {
      if (!destroyed) {
        busy = false
        applyTool()
      }
    }
  }
  async function pasteSelection() {
    if (!clipboard.length) return
    const copies = await util.enlivenObjects(clipboard, { signal })
    if (destroyed) return
    canvas.discardActiveObject()
    for (const object of copies) {
      object.set({ left: object.left + 18, top: object.top + 18 })
      canvas.add(object)
    }
    clipboard = copies.map(object => object.toObject())
    canvas.setActiveObject(copies.length === 1 ? copies[0] : new ActiveSelection(copies, { canvas }))
    canvas.requestRenderAll()
    record()
  }
  function deleteSelection() {
    const active = canvas.getActiveObjects()
    canvas.discardActiveObject()
    canvas.remove(...active)
    canvas.requestRenderAll()
    record()
  }

  canvas.on('path:created', ({ path }) => {
    path.set({ erasable: true, editorRole: 'pen' })
    record()
  })
  const stopErase = eraser.on('end', async event => {
    event.preventDefault()
    if (!event.detail.targets.length || destroyed) return
    busy = true
    updateControls()
    try {
      await eraser.commit(event.detail)
      if (!destroyed) {
        canvas.requestRenderAll()
        record()
      }
    } catch {
      if (!destroyed) storage.report('Не удалось применить ластик')
    } finally {
      if (!destroyed) {
        busy = false
        applyTool()
      }
    }
  })
  canvas.on('object:modified', () => record())
  for (const event of ['selection:created', 'selection:updated', 'selection:cleared']) canvas.on(event, updateControls)
  canvas.on('mouse:down', ({ e, scenePoint, viewportPoint }) => {
    if (busy || e.button > 0) return
    if (!canvas.getActiveObject()?.isEditing) focusTarget.focus({ preventScroll: true })
    if (tool === 'pan') {
      gesture = viewportPoint
      canvas.setCursor('grabbing')
      return
    }
    if (!editable || loadError) return
    if (shapeTools.includes(tool)) gesture = scenePoint
    if (tool === 'text' || tool === 'sticky') {
      const sticky = tool === 'sticky'
      const text = new Textbox(sticky ? 'Заметка' : 'Текст', {
        left: scenePoint.x, top: scenePoint.y, originX: 'left', originY: 'top',
        width: sticky ? 144 : 160, fontSize: 20, fontFamily: 'Inter, Helvetica Neue, Arial, sans-serif',
        fill: sticky ? colors.ink : stroke.value, backgroundColor: sticky ? fill.value : '',
        textAlign: sticky ? 'center' : 'left', lineHeight: sticky ? 1.65 : 1.15,
        erasable: true, editorRole: tool,
      })
      canvas.add(text)
      selectTool('select')
      canvas.setActiveObject(text)
      record()
      text.enterEditing()
      text.selectAll()
      canvas.requestRenderAll()
    }
  })
  canvas.on('mouse:move', ({ scenePoint, viewportPoint }) => {
    if (!gesture || busy) return
    if (tool === 'pan') {
      canvas.relativePan(viewportPoint.subtract(gesture))
      gesture = viewportPoint
    } else if (shapeTools.includes(tool)) {
      if (preview) canvas.remove(preview)
      preview = makeShape(tool, gesture, scenePoint, paint())
      canvas.add(preview)
    }
  })
  canvas.on('mouse:up', () => {
    if (!gesture) return
    gesture = undefined
    if (tool === 'pan') {
      canvas.setCursor('grab')
      if (editable && !loadError) save()
    } else if (preview) {
      const object = preview
      preview = undefined
      selectTool('select')
      canvas.setActiveObject(object)
      canvas.requestRenderAll()
      record()
    }
  })
  canvas.on('mouse:wheel', ({ e, viewportPoint }) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    changeZoom(canvas.getZoom() * Math.exp(-e.deltaY * .002), viewportPoint)
  })

  toolbar.addEventListener('change', event => {
    applyTool()
    if (tool !== 'select') return
    const { name, value } = event.target
    for (const object of canvas.getActiveObjects()) {
      if (name === 'fill' && ['pen', 'line', 'arrow'].includes(object.editorRole)) continue
      const property = name === 'fill' && object.editorRole === 'sticky' ? 'backgroundColor' : name
      object.set(property, name === 'strokeWidth' ? Number(value) : value)
      object.setCoords()
    }
    canvas.requestRenderAll()
    record()
  }, { signal })
  panel.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.editorAction
    if (!action) return
    if (Object.hasOwn(tools, action)) selectTool(action)
    if (action === 'zoomOut') changeZoom(canvas.getZoom() / 1.25)
    if (action === 'zoomIn') changeZoom(canvas.getZoom() * 1.25)
    if (action === 'reset') resetView()
    if (action === 'fit') fitContent()
    if (!editable || busy || loadError) return
    if (action === 'undo') void restore(current - 1)
    if (action === 'redo') void restore(current + 1)
    if (action === 'copy') void copySelection().catch(() => storage.report('Не удалось скопировать объекты'))
    if (action === 'delete') deleteSelection()
  }, { signal })
  panel.addEventListener('keydown', event => {
    if (!editable || busy || loadError || canvas.getActiveObject()?.isEditing || event.target.closest('input, select, textarea')) return
    const key = event.key.toLowerCase()
    const command = event.ctrlKey || event.metaKey
    if (command && key === 'z') void restore(current + (event.shiftKey ? 1 : -1))
    else if (command && key === 'y') void restore(current + 1)
    else if (command && key === 'c' && canvas.getActiveObjects().length) {
      void copySelection(false).catch(() => storage.report('Не удалось скопировать объекты'))
    }
    else if (command && key === 'v' && clipboard.length) {
      busy = true
      applyTool()
      void pasteSelection().catch(() => storage.report('Не удалось вставить объекты')).finally(() => {
        if (!destroyed) { busy = false; applyTool() }
      })
    } else if (['delete', 'backspace'].includes(key) && canvas.getActiveObjects().length) deleteSelection()
    else if (key === 'escape') {
      canvas.discardActiveObject()
      canvas.requestRenderAll()
      return
    } else return
    event.preventDefault()
  }, { signal })

  const resize = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect
    if (width > 0 && height > 0) canvas.setDimensions({ width: Math.round(width), height: Math.round(height) })
  })
  resize.observe(surface)
  async function initialize() {
    if (storage.value) {
      busy = true
      applyTool()
      try {
        await canvas.loadFromJSON(storage.value.scene, undefined, { signal })
        if (destroyed) return
        const view = storage.value.view
        if (Array.isArray(view) && view.length === 6 && view.every(Number.isFinite) && view[0] >= .25 && view[0] <= 4) {
          canvas.setViewportTransform(view)
          findButton('reset').textContent = Math.round(canvas.getZoom() * 100) + '%'
        }
      } catch {
        if (destroyed) return
        loadError = true
        storage.report('Не удалось открыть сохранённое полотно')
      }
    }
    history = [frame()]
    busy = false
    applyTool()
    canvas.requestRenderAll()
  }
  void initialize()

  return {
    setEditable(value) {
      if (value === editable) return
      editable = value
      selectTool('select')
    },
    destroy() {
      if (canvas.getActiveObject()?.isEditing) canvas.getActiveObject().exitEditing()
      destroyed = true
      stopErase()
      eraser.dispose()
      resize.disconnect()
      storage.flush()
      void canvas.dispose().catch(() => {})
    },
  }
}
