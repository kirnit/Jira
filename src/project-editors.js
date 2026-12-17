import { control } from './editor-controls.js'
import { editorStorage } from './materials-save.js'
import { StaticCanvas } from 'fabric'
import { drawingMarkup, mountDrawing } from './project-drawing.js'
import { notesMarkup, mountNotes } from './project-notes.js'

function panelMarkup(kind, title, body) {
  return `<section class="editor-panel editor-${kind}" aria-labelledby="editor-heading-${kind}">
    <header class="editor-heading">
      <h2 id="editor-heading-${kind}">${title}</h2>
      <div class="editor-heading-actions">
        <span class="editor-status" role="status"></span>
        <button type="button" class="button secondary editor-retry" hidden>Повторить сохранение</button>
        ${control('fullscreen', 'Полноэкранный режим · ' + title, 'expand', 'aria-haspopup="dialog"')}
      </div>
    </header>
    ${body}
  </section>`
}

function setupSplitter(host, separator, signal) {
  let drag
  let ratio = 70
  function setRatio(value) {
    ratio = Math.round(Math.max(38, Math.min(75, value)))
    host.style.setProperty('--drawing-share', `${ratio}%`)
    separator.setAttribute('aria-valuenow', String(ratio))
  }

  separator.addEventListener('pointerdown', event => {
    if (event.button !== 0) return
    const box = host.getBoundingClientRect()
    drag = { start: box.left, width: box.width }
    separator.setPointerCapture(event.pointerId)
    separator.focus({ preventScroll: true })
  }, { signal })
  separator.addEventListener('pointermove', event => {
    if (drag) setRatio((event.clientX - drag.start) / drag.width * 100)
  }, { signal })
  separator.addEventListener('lostpointercapture', () => { drag = undefined }, { signal })
  separator.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') setRatio(ratio - 3)
    else if (event.key === 'ArrowRight') setRatio(ratio + 3)
    else if (event.key === 'Home') setRatio(38)
    else if (event.key === 'End') setRatio(75)
    else return
    event.preventDefault()
  }, { signal })
}

function setupFullscreen(host, dialog, signal) {
  let active
  function restore() {
    if (!active) return
    const { panel, placeholder, toggle, markup, label } = active
    active = undefined
    placeholder.replaceWith(panel)
    toggle.innerHTML = markup
    toggle.setAttribute('aria-label', label)
    toggle.title = label
    toggle.focus({ preventScroll: true })
  }

  host.addEventListener('click', event => {
    const toggle = event.target.closest('[data-editor-action=fullscreen]')
    if (!toggle) return
    if (dialog.open) {
      dialog.close()
      restore()
      return
    }
    const panel = toggle.closest('.editor-panel')
    const placeholder = document.createElement('div')
    placeholder.className = 'editor-fullscreen-placeholder'
    placeholder.style.height = panel.getBoundingClientRect().height + 'px'
    const label = toggle.getAttribute('aria-label')
    active = { panel, placeholder, toggle, markup: toggle.innerHTML, label }
    dialog.setAttribute('aria-labelledby', panel.querySelector('h2').id)
    const close = document.createElement('template')
    close.innerHTML = control('fullscreen', 'Закрыть полноэкранный режим', 'close')
    toggle.innerHTML = close.content.firstElementChild.innerHTML
    toggle.setAttribute('aria-label', 'Закрыть полноэкранный режим')
    toggle.title = 'Закрыть полноэкранный режим'
    panel.replaceWith(placeholder)
    dialog.append(panel)
    dialog.showModal()
    toggle.focus({ preventScroll: true })
  }, { signal })
  dialog.addEventListener('close', restore, { signal })
  return () => { if (dialog.open) dialog.close(); restore() }
}


export function mountEditorFrames(host, split) {
  const events = new AbortController()
  const { signal } = events
  const dialog = document.createElement('dialog')
  dialog.className = 'editor-fullscreen'
  host.append(dialog)
  const separator = host.querySelector('.editor-separator')
  if (split) setupSplitter(host, separator, signal)
  const closeFullscreen = setupFullscreen(host, dialog, signal)
  return () => { closeFullscreen(); events.abort() }
}

export function mountMaterialEditor(host, doc, { request, actorId, editable }) {
  const events = new AbortController()
  const { signal } = events
  const drawing = doc.type === 'canvas'
  host.innerHTML = drawing
    ? panelMarkup('drawing', 'Рабочее полотно', drawingMarkup())
    : panelMarkup('notes', 'Заметки', notesMarkup())
  const panel = host.firstElementChild
  let editor
  try {
    const storage = editorStorage(doc, actorId, request, panel, signal, editable)
    editor = drawing ? mountDrawing(panel, storage, signal, editable) : mountNotes(panel, storage, signal, editable)
  } catch (error) {
    events.abort()
    throw error
  }
  return () => { editor.destroy(); events.abort() }
}

export async function renderMaterialPreview(element, document, signal) {
  if (!document.content?.scene?.objects?.length) {
    element.textContent = 'Пустое полотно'
    return
  }
  const canvasElement = element.ownerDocument.createElement('canvas')
  canvasElement.setAttribute('aria-hidden', 'true')
  element.replaceChildren(canvasElement)
  const canvas = new StaticCanvas(canvasElement, { width: 420, height: 172 })
  try {
    await canvas.loadFromJSON(document.content.scene, undefined, { signal })
    if (signal.aborted) return
    const bounds = canvas.getObjects().map(object => object.getBoundingRect())
    const left = Math.min(...bounds.map(box => box.left))
    const right = Math.max(...bounds.map(box => box.left + box.width))
    const top = Math.min(...bounds.map(box => box.top))
    const bottom = Math.max(...bounds.map(box => box.top + box.height))
    const zoom = Math.min(1.5, (canvas.width - 32) / (right - left || 1), (canvas.height - 28) / (bottom - top || 1))
    canvas.setViewportTransform([zoom, 0, 0, zoom,
      (canvas.width - (left + right) * zoom) / 2, (canvas.height - (top + bottom) * zoom) / 2,
    ])
    canvas.renderAll()
    const preview = element.ownerDocument.createElement('img')
    preview.src = canvas.toDataURL()
    preview.alt = ''
    element.replaceChildren(preview)
  } finally {
    await canvas.dispose()
  }
}
