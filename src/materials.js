import { mountEditorFrames, mountMaterialEditor, renderMaterialPreview } from './project-editors.js'
import { discardMaterial, flushMaterial, flushProjectMaterials, recoverProjectDrafts } from './materials-save.js'

const labels = {
  canvas: { heading: 'Полотно', plural: 'Полотна', name: 'Новое полотно', legacy: 'Полотно из браузера' },
  note: { heading: 'Заметка', plural: 'Заметки', name: 'Новая заметка', legacy: 'Заметки из браузера' },
}
const date = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric' })
const ordering = new Intl.Collator('ru', { numeric: true })
const catalogPrefs = new Map()
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])
const option = (value, label, active) => `<option value="${escape(value)}"${active ? ' selected' : ''}>${escape(label)}</option>`
const actionButton = (action, label, extra = '') => `<button type="button" class="button secondary" data-material-action="${action}" ${extra}>${label}</button>`
const noteIcon = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h8"/></svg>'
const moreIcon = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>'
const sprintLabel = status => ({ active: 'Текущий', done: 'Завершён', planned: 'Запланирован' })[status] ?? ''
const scopeChooser = (projectOnly, left, right) => `<div class="material-segment" role="group" aria-label="Уровень материалов">
  <button type="button" data-material-action="scope-project" aria-pressed="${projectOnly}">${left}</button>
  <button type="button" data-material-action="scope-sprint" aria-pressed="${!projectOnly}">${right}</button>
</div>`
const placeholder = (heading, message, action = '') => `<div class="material-placeholder"><h2>${heading}</h2><p class="empty-state">${message}</p>${action}</div>`

async function importLegacy(request, projectId, canImport) {
  if (!canImport) return
  for (const [type, field] of [['canvas', 'drawing'], ['note', 'notes']]) {
    const key = `dsc-boards-v1:project:${projectId}:${field}`
    const raw = localStorage.getItem(key)
    if (!raw) continue
    let record
    try { record = JSON.parse(raw) } catch { continue }
    if (record.version !== 1 || !record.value) continue
    await request('import', { type, title: labels[type].legacy, content: record.value })
    if (localStorage.getItem(key) === raw) localStorage.removeItem(key)
  }
}

function listenForPreviews(container, request) {
  const events = new AbortController()
  const { signal } = events
  const observer = new IntersectionObserver(records => {
    for (const { target, isIntersecting } of records) {
      if (!isIntersecting) continue
      observer.unobserve(target)
      void request('get', { id: target.dataset.preview }).then(doc => {
        if (!signal.aborted) return renderMaterialPreview(target, doc, signal)
      }).catch(() => {
        if (!signal.aborted) target.textContent = 'Миниатюра недоступна'
      })
    }
  }, { rootMargin: '100px' })
  for (const preview of container.querySelectorAll('[data-preview]')) observer.observe(preview)
  return () => { observer.disconnect(); events.abort() }
}

export function mountMaterials(host, initial) {
  const events = new AbortController()
  const { signal } = events
  const mode = initial.tab === 'board' ? 'board' : initial.documentId ? 'single' : 'catalog'
  const catalog = catalogPrefs.get(initial.project.id) ?? { projectOnly: true, sprintId: null, sort: 'updated' }
  let current = initial
  let docs = []
  let loaded = false
  let projectOnly = mode === 'board' ? !initial.sprintId : catalog.projectOnly
  let sort = catalog.sort
  let catalogSprint = catalog.sprintId
  let activeViews = new Map()
  let closeFrames
  let stopPreviews
  let operation = null
  let busy = false
  let revision = 0

  const projectId = initial.project.id
  const actorId = initial.actorId
  const materialsUrl = initial.projectUrl + '/materials'
  const toDocument = id => materialsUrl + '/' + encodeURIComponent(id)
  const isStages = initial.isStages
  const sprintWord = isStages ? 'Этап' : 'Спринт'
  const sprintPlural = isStages ? 'Этапы' : 'Спринты'
  const sprintName = sprint => isStages ? sprint.name.replace(/^Спринт(?=\s+\d)/i, 'Этап') : sprint.name
  const context = () => {
    const { id, department, status, memberIds, sprints } = current.project
    return { actor_id: actorId, project: { id, department, status, memberIds, sprints: sprints.map(({ id }) => ({ id })) }, folder: current.folder }
  }

  async function request(action, fields, keepalive = false) {
    const body = JSON.stringify({ ...context(), ...fields, action })
    let response, data
    try {
      response = await fetch('/api/materials', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        keepalive: keepalive && body.length < 20_000,
      })
      data = await response.json()
    } catch {
      throw new Error('Нет связи с сервером материалов.')
    }
    if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status })
    return data
  }

  const sortedSprints = () => [...current.project.sprints].sort((a, b) => b.start.localeCompare(a.start))
  const chosenSprintId = () => {
    if (mode === 'board') return current.sprintId
    const sprints = sortedSprints()
    return sprints.find(item => item.id === catalogSprint)?.id ?? sprints.find(item => item.status === 'active')?.id ?? sprints[0]?.id
  }
  const scopeId = () => projectOnly ? null : chosenSprintId() ?? null
  const hasScope = () => projectOnly || Boolean(chosenSprintId())
  const scopeDocs = () => hasScope() ? docs.filter(doc => doc.sprint_id === scopeId()) : []
  const editable = () => current.editable
  function saveCatalogPrefs() {
    catalogPrefs.set(projectId, { projectOnly, sprintId: chosenSprintId(), sort })
  }

  const body = document.createElement('div')
  body.className = 'materials-' + mode
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-labelledby', 'material-dialog-title')
  host.replaceChildren(body, dialog)
  function showError(message) {
    body.innerHTML = `<p class="empty-state" role="status">${escape(message)}</p>${actionButton('retry', 'Повторить')}`
  }

  function closeViews() {
    closeFrames?.()
    closeFrames = undefined
    for (const view of activeViews.values()) view.dispose?.()
    activeViews = new Map()
  }
  const selections = new Map()
  const getSelection = type => selections.get(JSON.stringify([scopeId(), type]))
  function selectDoc(type, id) { selections.set(JSON.stringify([scopeId(), type]), id) }

  function slotsMarkup() {
    return `<div class="project-editors">
      <div class="material-slot" data-slot="canvas"><div class="material-selector"></div><div class="material-editor-mount"></div></div>
      <div class="editor-separator" role="separator" aria-label="Ширина рабочего полотна" aria-orientation="vertical"
        aria-valuemin="38" aria-valuemax="75" aria-valuenow="70" tabindex="0"></div>
      <div class="material-slot" data-slot="note"><div class="material-selector"></div><div class="material-editor-mount"></div></div>
    </div>`
  }

  function openEditor(mount, key, id) {
    if (activeViews.get(key)?.id === id) return
    activeViews.get(key)?.dispose?.()
    const view = { id, dispose: undefined }
    activeViews.set(key, view)
    mount.innerHTML = '<p class="empty-state" role="status">Открываем материал…</p>'
    void flushMaterial(id, actorId).then(() => request('get', { id })).then(doc => {
      if (signal.aborted || activeViews.get(key) !== view) return
      view.dispose = mountMaterialEditor(mount, doc, { request, actorId, editable: editable() })
    }).catch(error => {
      if (!signal.aborted && activeViews.get(key) === view) {
        activeViews.delete(key)
        mount.innerHTML = `<p class="empty-state" role="status">${escape(error.message)}</p>${actionButton('retry-editor', 'Повторить')}`
      }
    })
  }

  function renderBoard() {
    if (!body.querySelector('.project-editors')) {
      body.innerHTML = '<div class="material-scope"></div>' + slotsMarkup()
      closeFrames = mountEditorFrames(body.querySelector('.project-editors'), true)
    }
    const selectedSprint = current.project.sprints.find(item => item.id === current.sprintId)
    body.querySelector('.material-scope').innerHTML = scopeChooser(projectOnly, 'Проект', sprintWord) +
      (projectOnly ? '' : `<span>${escape(selectedSprint ? sprintName(selectedSprint) : `Нет выбранного ${isStages ? 'этапа' : 'спринта'}`)}</span>`)
    const items = scopeDocs()
    for (const type of Object.keys(labels)) {
      const slot = body.querySelector(`[data-slot="${type}"]`)
      const selector = slot.querySelector('.material-selector')
      const mount = slot.querySelector('.material-editor-mount')
      const choices = items.filter(doc => doc.type === type)
      const id = choices.find(doc => doc.id === getSelection(type))?.id ?? choices[0]?.id
      selector.innerHTML = (choices.length ? `<select data-material-select="${type}" aria-label="${labels[type].heading}">${choices.map(doc => option(doc.id, doc.title, doc.id === id)).join('')}</select>` : '') +
        (hasScope() && editable() ? actionButton('create', `+ ${labels[type].name}`, `data-type="${type}"`) : '')
      if (id) {
        selectDoc(type, id)
        openEditor(mount, type, id)
      } else {
        activeViews.get(type)?.dispose?.()
        activeViews.delete(type)
        mount.innerHTML = placeholder(labels[type].plural, hasScope() ? 'Здесь пока нет сохранённых материалов.' : `Выберите ${sprintWord.toLowerCase()} на доске.`)
      }
    }
  }

  function meta(doc) {
    const author = current.authors[doc.updated_by]
    return `<span class="material-meta"><time datetime="${escape(doc.updated_at)}">${date.format(new Date(doc.updated_at))}</time>
      ${author ? `<span>${escape(author)}</span>` : ''}</span>`
  }
  function menu(doc) {
    const operations = editable()
      ? [['rename', 'Переименовать'], ['duplicate', 'Дублировать'], ['move', 'Переместить'], ['delete', 'Удалить']]
      : []
    return `<details class="material-menu" data-document-id="${escape(doc.id)}"><summary aria-label="Действия · ${escape(doc.title)}">${moreIcon}</summary><div>
      ${[['open', 'Открыть'], ...operations].map(([action, label]) => `<button type="button" data-material-action="${action}" data-id="${escape(doc.id)}">${label}</button>`).join('')}
    </div></details>`
  }

  function renderCatalog() {
    saveCatalogPrefs()
    stopPreviews?.()
    const items = [...scopeDocs()].sort((a, b) => sort === 'name'
      ? ordering.compare(a.title, b.title) : b.updated_at.localeCompare(a.updated_at) || ordering.compare(a.title, b.title))
    const canvases = items.filter(doc => doc.type === 'canvas')
    const notes = items.filter(doc => doc.type === 'note')
    const sprints = sortedSprints()
    body.innerHTML = `<div class="material-catalog-tools">
      ${scopeChooser(projectOnly, 'Общие материалы', sprintPlural)}
      <div class="material-filters">
        ${!projectOnly && sprints.length ? `<select aria-label="${sprintWord}" data-material-select="sprint">${sprints.map(sprint => option(sprint.id, `${sprintName(sprint)} · ${sprintLabel(sprint.status)}`, sprint.id === chosenSprintId())).join('')}</select>` : ''}
        <select aria-label="Сортировка материалов" data-material-select="sort">${option('updated', 'По дате изменения', sort === 'updated')}${option('name', 'По названию', sort === 'name')}</select>
        ${editable() && hasScope() ? '<button class="button primary" type="button" data-material-action="create">+ Создать</button>' : ''}
      </div>
    </div>
    <section aria-label="Полотна"><h2>Полотна</h2>
      ${canvases.length ? `<ul class="material-cards">${canvases.map(doc => `<li class="material-card">
        <a href="${toDocument(doc.id)}"><span class="material-preview" aria-hidden="true" data-preview="${escape(doc.id)}"></span><strong>${escape(doc.title)}</strong></a>
        ${meta(doc)}${menu(doc)}</li>`).join('')}</ul>` : '<p class="empty-state">Полотен пока нет.</p>'}
    </section>
    <section aria-label="Заметки"><h2>Заметки</h2>
      ${notes.length ? `<ul class="material-list">${notes.map(doc => `<li class="material-row">
        <a href="${toDocument(doc.id)}">${noteIcon}<strong>${escape(doc.title)}</strong></a>${meta(doc)}${menu(doc)}</li>`).join('')}</ul>` : '<p class="empty-state">Заметок пока нет.</p>'}
    </section>`
    body.classList.add('material-catalog')
    stopPreviews = listenForPreviews(body, request)
  }

  function renderSingle() {
    const doc = docs.find(item => item.id === current.documentId)
    closeViews()
    if (!doc) {
      body.innerHTML = `<div class="material-single-title"><a class="back-button" href="${materialsUrl}" aria-label="К материалам">←</a><h2>Материал не найден</h2></div>`
      return
    }
    const sprint = current.project.sprints.find(item => item.id === doc.sprint_id)
    body.innerHTML = `<div class="material-single-title"><a class="back-button" href="${materialsUrl}" aria-label="К материалам">←</a>
      <div><h2>${escape(doc.title)}</h2><p class="empty-state">${escape(sprint ? sprintName(sprint) : 'Общие материалы')}</p></div></div>
      <div class="project-editors"><div class="material-editor-mount"></div></div>`
    closeFrames = mountEditorFrames(body.querySelector('.project-editors'), false)
    openEditor(body.querySelector('.material-editor-mount'), 'single', doc.id)
  }

  function render() {
    if (mode === 'board') renderBoard()
    else if (mode === 'catalog') renderCatalog()
    else renderSingle()
  }

  async function load() {
    const attempt = ++revision
    body.innerHTML = '<p class="empty-state" role="status">Загружаем материалы…</p>'
    try {
      await flushProjectMaterials(projectId)
      await importLegacy(request, projectId, current.project.memberIds.includes(actorId))
      let results = await request('list')
      if (editable() && await recoverProjectDrafts(results, actorId, request)) results = await request('list')
      if (signal.aborted || attempt !== revision) return
      docs = results
      loaded = true
      render()
    } catch (error) {
      if (signal.aborted || attempt !== revision) return
      showError(error.message)
    }
  }

  function openForm(action, doc, type, button) {
    if (!editable() || busy) return
    operation = { action, doc, type, trigger: button.closest('details')?.querySelector('summary') ?? button }
    const title = { create: 'Создать материал', rename: 'Переименовать материал', duplicate: 'Дублировать материал', move: 'Переместить материал', delete: 'Удалить материал?' }[action]
    const destination = [option('', 'Общие материалы', !doc?.sprint_id),
      ...sortedSprints().map(sprint => option(sprint.id, sprintName(sprint), doc?.sprint_id === sprint.id))].join('')
    const typePicker = type ? '' : `<div class="field"><label for="material-type">Тип</label>
      <select id="material-type" name="type">${option('canvas', 'Полотно', true)}${option('note', 'Заметка', false)}</select></div>`
    let fields = ''
    if (action === 'create' || action === 'rename') {
      fields = (action === 'create' ? typePicker : '') + `<label class="field">Название<input name="title" type="text" maxlength="120" value="${escape(doc?.title)}" autocomplete="off" required autofocus></label>`
    } else if (action === 'move') fields = `<label class="field">Куда переместить<select name="sprint_id">${destination}</select></label>`
    else fields = `<p class="description">${action === 'delete' ? 'Будет удалён материал' : 'Будет создана копия материала'} «${escape(doc.title)}».</p>`
    dialog.innerHTML = `<div class="dialog-heading"><h2 id="material-dialog-title">${title}</h2></div>
      <form class="material-form">${fields}<p class="material-form-error" role="alert"></p>
        <div class="material-dialog-actions">${actionButton('cancel', 'Отмена')}<button class="button primary" type="submit">${title.split(' ')[0]}</button></div>
      </form>`
    dialog.showModal()
  }

  dialog.addEventListener('submit', async event => {
    event.preventDefault()
    if (!operation || busy) return
    const { action, doc, type } = operation
    const fields = Object.fromEntries(new FormData(event.target))
    const submit = event.target.querySelector('button[type=submit]')
    submit.disabled = true
    busy = true
    try {
      if (action === 'duplicate' && !(await flushMaterial(doc.id, actorId))) throw new Error('Сначала сохраните изменения исходного материала.')
      const result = await request(action, {
        id: doc?.id, type: type ?? fields.type, title: fields.title,
        sprint_id: action === 'create' ? scopeId() : fields.sprint_id || null,
      })
      if (signal.aborted) return
      if (action === 'delete') {
        discardMaterial(doc.id, actorId)
        docs = docs.filter(item => item.id !== doc.id)
      } else {
        docs = [result, ...docs.filter(item => item.id !== result.id)]
        if (mode === 'board' && action === 'create') selectDoc(result.type, result.id)
      }
      dialog.close()
      render()
    } catch (error) {
      if (!signal.aborted) dialog.querySelector('.material-form-error').textContent = error.message
    } finally {
      submit.disabled = false
      busy = false
    }
  }, { signal })
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault() }, { signal })
  dialog.addEventListener('close', () => {
    if (!operation || signal.aborted) return
    const { doc, trigger, type } = operation
    operation = null
    const replacement = doc ? host.querySelector(`[data-document-id="${CSS.escape(doc.id)}"] > summary`) : null
    const control = replacement ?? (trigger.isConnected ? trigger : null)
      ?? (type && host.querySelector(`[data-material-select="${type}"]`))
      ?? host.querySelector('[data-material-action=create], .material-segment [aria-pressed=true]')
    control?.focus({ preventScroll: true })
  }, { signal })

  host.addEventListener('change', event => {
    const value = event.target.dataset.materialSelect
    if (!value) return
    if (value === 'sort') sort = event.target.value
    else if (value === 'sprint') catalogSprint = event.target.value
    else selectDoc(value, event.target.value)
    render()
    host.querySelector(`[data-material-select="${value}"]`)?.focus({ preventScroll: true })
  }, { signal })

  document.addEventListener('click', event => {
    for (const details of host.querySelectorAll('.material-menu[open]')) {
      if (!details.contains(event.target) || event.target.closest('button')) details.open = false
    }
  }, { signal })
  host.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    const open = event.target.closest('.material-menu[open]')
    if (open) { open.open = false; open.querySelector('summary').focus() }
  }, { signal })
  host.addEventListener('click', event => {
    const button = event.target.closest('[data-material-action]')
    if (!button) return
    const { materialAction: action, id, type } = button.dataset
    if (action === 'retry') return void load()
    if (action === 'retry-editor') return render()
    if (action === 'cancel') { if (!busy) dialog.close(); return }
    if (action === 'scope-project' || action === 'scope-sprint') {
      projectOnly = action === 'scope-project'
      render()
      host.querySelector(`[data-material-action="${action}"]`)?.focus({ preventScroll: true })
      return
    }
    if (action === 'open') { location.hash = toDocument(id); return }
    const doc = docs.find(item => item.id === id)
    if (action === 'create' || doc) openForm(action, doc, type, button)
  }, { signal })

  void load()
  return {
    update(next) {
      const sprintChanged = next.sprintId !== current.sprintId
      const sprintListChanged = JSON.stringify(next.project.sprints) !== JSON.stringify(current.project.sprints)
      current = next
      if (!loaded || mode !== 'board' || projectOnly) {
        if (loaded && mode === 'catalog' && sprintListChanged) render()
        return
      }
      if (sprintChanged) render()
    },
    destroy() {
      events.abort()
      closeViews()
      stopPreviews?.()
      if (dialog.open) dialog.close()
    },
  }
}
