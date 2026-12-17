const paths = {
  select: 'M4 3l15 10-7 1-3 6Z',
  pan: 'M6 12V8a1.5 1.5 0 0 1 3 0v3-6a1.5 1.5 0 0 1 3 0v6-5a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v6a6 6 0 0 1-12 0l-2-2a1.5 1.5 0 0 1 2-2l3 2',
  pen: 'M4 20l1-5L16 4a2 2 0 0 1 3 3L8 19Zm10-14 3 3',
  erase: 'm4 14 9-9a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-8 8H8Zm4-4 8 8m-4 2h9',
  line: 'M4 20 20 4',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  rect: 'M4 5h16v14H4Z',
  ellipse: 'M21 12a9 7 0 1 1-18 0 9 7 0 1 1 18 0Z',
  text: 'M5 6V4h14v2m-7-2v16m-3 0h6',
  sticky: 'M4 4h16v10l-6 6H4Zm10 16v-6h6',
  copy: 'M8 8h12v12H8ZM4 16V4h12',
  delete: 'M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7',
  undo: 'm9 6-5 5 5 5m-5-5h10a5 5 0 0 1 5 5v2',
  redo: 'm15 6 5 5-5 5m5-5H10a5 5 0 0 0-5 5v2',
  expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
  fit: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5M9 9h6v6H9Z',
  close: 'm6 6 12 12M6 18 18 6',
  minus: 'M5 12h14',
  plus: 'M5 12h14m-7-7v14',
  bullet: 'M8 5h12M8 12h12M8 19h12M4 5h.01M4 12h.01M4 19h.01',
  ordered: 'M10 5h10m-10 7h10m-10 7h10M4 4l1-1v5m-1 4c.5-2 3-2 3 0 0 1-3 2-3 4h3m-3 2c1-1 3 0 2 1 2 2-1 3-2 2',
  task: 'M4 4h16v16H4Zm4 8 3 3 5-6',
  quote: 'M9 6H5l-1 7h5v-2H7m12-5h-4l-1 7h5v-2h-2',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18',
  link: 'm10 14 4-4m-6 5-2 2a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m4 1 2-2a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0',
}

export function control(action, label, icon = action, extras = '') {
  const visual = paths[icon]
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[icon]}"/></svg>`
    : `<span aria-hidden="true">${icon}</span>`
  return `<button class="editor-button" type="button" data-editor-action="${action}" title="${label}" aria-label="${label}" ${extras}>${visual}</button>`
}

const drafts = new Map()
const activeSaves = new Set()

export function editorStorage(key, panel, signal) {
  const status = panel.querySelector('.editor-status')
  const retry = panel.querySelector('.editor-retry')
  let baseline = localStorage.getItem(key)
  let timer
  function report(message, canRetry = false) {
    status.textContent = message
    retry.hidden = !canRetry
  }
  function flush(force = false) {
    clearTimeout(timer)
    const draft = drafts.get(key)
    if (!draft) return
    try {
      if (!force && localStorage.getItem(key) !== draft.baseline) {
        report('Есть изменения в другой вкладке', true)
        return
      }
      localStorage.setItem(key, draft.data)
      baseline = draft.data
      drafts.delete(key)
      report('✓ Сохранено')
    } catch {
      report('Не удалось сохранить', true)
    }
  }
  function queue(value, delay = 0) {
    const data = JSON.stringify({ version: 1, value })
    const priorDraft = drafts.get(key)
    if (data === baseline && !priorDraft) return
    drafts.set(key, { baseline: priorDraft ? priorDraft.baseline : baseline, data })
    clearTimeout(timer)
    if (delay) {
      report('Сохраняем…')
      timer = setTimeout(flush, delay)
    } else flush()
  }
  const pending = drafts.get(key)
  const stored = JSON.parse(pending?.data ?? baseline ?? 'null')
  if (stored && stored.version !== 1) throw new Error('Unsupported editor document version')
  report(pending ? 'Есть несохранённые изменения' : stored ? '✓ Сохранено' : 'Пока без изменений', Boolean(pending))
  retry.addEventListener('click', () => {
    const draft = drafts.get(key)
    const conflict = draft && localStorage.getItem(key) !== draft.baseline
    if (!conflict || window.confirm('Сохранить текущую версию поверх изменений из другой вкладки?')) flush(true)
  }, { signal })
  window.addEventListener('pagehide', () => flush(), { signal })
  activeSaves.add(flush)
  signal.addEventListener('abort', () => activeSaves.delete(flush), { once: true })
  return { value: stored?.value, queue, flush, report }
}

window.addEventListener('beforeunload', event => {
  for (const flush of activeSaves) flush()
  if (!drafts.size) return
  event.preventDefault()
  event.returnValue = true
})
