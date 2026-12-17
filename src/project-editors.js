import { control, editorStorage } from './editor-controls.js'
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

export function mountProjectEditors(host, key, initialEditable) {
  const events = new AbortController()
  const { signal } = events
  host.innerHTML = `
    ${panelMarkup('drawing', 'Рабочее полотно', drawingMarkup())}
    <div class="editor-separator" role="separator" aria-label="Ширина рабочего полотна" aria-orientation="vertical"
      aria-controls="editor-drawing-panel editor-notes-panel" aria-valuemin="38" aria-valuemax="75" aria-valuenow="70" tabindex="0"></div>
    ${panelMarkup('notes', 'Заметки', notesMarkup())}
    <dialog class="editor-fullscreen"></dialog>`
  const drawingPanel = host.querySelector('.editor-drawing')
  const notesPanel = host.querySelector('.editor-notes')
  drawingPanel.id = 'editor-drawing-panel'
  notesPanel.id = 'editor-notes-panel'
  const drawingStorage = editorStorage(key + ':drawing', drawingPanel, signal)
  const notesStorage = editorStorage(key + ':notes', notesPanel, signal)
  const drawing = mountDrawing(drawingPanel, drawingStorage, signal, initialEditable)
  let notes
  try {
    notes = mountNotes(notesPanel, notesStorage, signal, initialEditable)
  } catch (error) {
    drawing.destroy()
    events.abort()
    throw error
  }
  setupSplitter(host, host.querySelector('.editor-separator'), signal)
  const closeFullscreen = setupFullscreen(host, host.querySelector('.editor-fullscreen'), signal)

  return {
    setEditable(value) {
      drawing.setEditable(value)
      notes.setEditable(value)
    },
    destroy() {
      closeFullscreen()
      drawing.destroy()
      notes.destroy()
      events.abort()
    },
  }
}
