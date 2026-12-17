import { blockers, canJoinProject, departments, nextSprintStart, projectCategories } from './board.js'
import {
  applyFlowAction, canAttachTaskPdf, canEditProject, canManageClubTask, canScheduleClubTask, createFlowDemo,
  currentSprint, dayKey, flowStatuses, historyEventIcon, maxPdfSize, nextSprint, recentTasksFor,
  rememberRecentTask, taskAssignees, taskDeadlineState, taskGraph, taskMoveError,
} from './flow.js'

const storageKey = 'dsc-flow-v1'
const header = document.querySelector('#masthead')
const content = document.querySelector('#content')
const dialog = document.querySelector('#dialog')
const notice = document.querySelector('#notice')
const dateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' })
const fullDateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })
const timeFormatter = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const monthFormatter = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' })

const icons = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 4h1m6 0h1m-8 3h1m6 0h1"/>',
  sliders: '<path d="M3 6h7m4 0h7M3 12h12m4 0h2M3 18h3m4 0h11"/><circle cx="12" cy="6" r="2"/><circle cx="17" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
  arrow: '<path d="M19 12H5m7-7-7 7 7 7"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4.5 4.5"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11h14V8m-9 4h4"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  task: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
  pr: '<path d="M20 11a8 8 0 0 1-8 8H5l1-4a8 8 0 1 1 14-4Z"/><path d="M9 10h6m-6 4h4"/>',
  smm: '<path d="m4 10 5 0 10-5v14l-10-5H4zm5 4 2 6H8l-2-6"/>',
  design: '<path d="m12 3 8 10-8 8-8-8zm0 11v7"/><circle cx="12" cy="12" r="2"/>',
  ticket: '<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zm12 2v2m0 2v2"/>',
  lab: '<path d="M9 3h6m-5 0v7l-6 9a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3M7 15h10"/>',
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-14-4 16"/>',
  network: '<path d="m8.6 10.1 6.8-4.2m-6.8 8 6.8 4.2"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="4.3" r="3"/><circle cx="18" cy="19.7" r="3"/>',
  file: '<path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm7 0v5h5m-10 5h6m-6 4h6"/>',
  backlog: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zm0 0v5h5M9 10h.1m3 0H15m-6 4h.1m3 0H15m-6 4h.1m3 0H15"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  cross: '<path d="m6 6 12 12M18 6 6 18"/>',
  transfer: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  edit: '<path d="m14 6 4 4M5 19l1-5L16.5 3.5a2.8 2.8 0 0 1 4 4L10 18z"/>',
  play: '<path d="m8 5 12 7-12 7z"/>',
  person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a7 5 0 0 1 14 0v1"/>',
  eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
  activity: '<path d="M4 7h16M4 12h16M4 17h11"/>',
}
const categoryIcons = { SMM: 'smm', PR: 'pr', 'D&M': 'design', EVENTS: 'ticket',
  'DSC Lab': 'lab', 'Хакатоны': 'code', General: 'network' }
const categories = Object.keys(categoryIcons)
const roleNames = { 'club-head': 'Хэд клуба', 'department-head': 'Хэд департамента', member: 'Участник' }
const homeTabs = { home: 'Главная', board: 'Быстрая доска', backlog: 'Быстрый бэклог', history: 'История' }
const projectTabs = { board: 'Доска', backlog: 'Бэклог', graph: 'Граф задач', history: 'История' }

let state = readState()
let actorId = sessionStorage.getItem('dsc-flow-profile') || 'ivan'
let homeTab = 'home'
let projectTab = 'board'
let viewedSprintId = null
let expandedSprints = false
let expandedProjects = false
let expandedClubArchive = false
let searchOpen = false
let searchQuery = ''
let sort = { key: 'date', direction: -1 }
let calendar = new Date()
let drag = null
let noticeTimer
let openTaskRef = null
let graphObserver
let pdfDatabase

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    if (saved?.users?.length && Array.isArray(saved.clubTasks) && Array.isArray(saved.workspaces)) return saved
  } catch {
    // A broken prototype snapshot can be replaced by the demo.
  }
  return createFlowDemo()
}

function getRoute() {
  const [path, query] = location.hash.slice(1).split('?')
  const [page, encoded] = path.split('/')
  const params = new URLSearchParams(query)
  const taskId = params.get('task')
  const tab = params.get('tab')
  let key
  try { key = decodeURIComponent(encoded ?? '') } catch { return { page: 'home' } }
  if (page === 'project') {
    const project = state.workspaces.find(item => item.id === key)
    if (project) return { page, project, taskId, tab }
  }
  if (page === 'category' && categories.includes(key)) return { page, category: key }
  if (['projects', 'calendar', 'admin'].includes(page)) return { page }
  return { page: 'home', taskId, tab }
}

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])

const user = id => state.users.find(person => person.id === id)
const actor = () => user(actorId) ?? user('ivan') ?? state.users[0]
const personName = id => user(id)?.name ?? 'Без исполнителя'
const shortName = id => user(id)?.name.split(' ')[0] ?? 'Без исполнителя'
const dateValue = value => new Date(value.length === 10 ? value + 'T12:00:00' : value)
const formatDate = value => value ? dateFormatter.format(dateValue(value)) : 'Без срока'
const formatFullDate = value => value ? fullDateFormatter.format(dateValue(value)) : '—'
const dateRange = sprint => formatDate(sprint.start) + ' — ' + formatDate(sprint.end)
const pathTo = (page, id) => '#' + page + (id ? '/' + encodeURIComponent(id) : '')
const tabPath = (project, tab) => pathTo(project ? 'project' : 'home', project?.id) +
  (tab === (project ? 'board' : 'home') ? '' : '?tab=' + encodeURIComponent(tab))
const taskKey = (project, task) => (project?.id ?? '') + ':' + task.id
const statusName = task => flowStatuses.find(status => status.id === task.status)?.name ?? '—'
const selectedSprint = project => project.sprints.find(sprint => sprint.id === viewedSprintId) ||
  currentSprint(project) || nextSprint(project)

function icon(name, size = 22) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`
}

function button(label, action, style = 'button', value = '', aria = '') {
  return `<button type="button" class="${style}" data-action="${action}" data-value="${escape(value)}"
    ${aria ? `aria-label="${escape(aria)}"` : ''}>${label}</button>`
}

function back(href) {
  return `<a class="icon-button" href="${href}" aria-label="Назад">${icon('arrow')}</a>`
}

function heading(title, href, actions = '', description = '') {
  return `<div class="page-heading"><div class="heading-copy"><div class="heading-title">
    ${href ? back(href) : ''}<h1>${escape(title)}</h1></div>
    ${description ? `<p>${escape(description)}</p>` : ''}</div>
    ${actions ? `<div class="actions">${actions}</div>` : ''}</div>`
}

function tabBar(tabs, selected) {
  return `<nav class="tabs" aria-label="Вкладки"><div class="tab-segments">${Object.entries(tabs).map(([id, name]) =>
    `<button type="button" data-action="tab" data-value="${id}" ${id === selected ? 'aria-current="page"' : ''}>
      ${name}</button>`).join('')}</div></nav>`
}

function renderHeader(route) {
  const wasOpen = header.querySelector('.account')?.open
  header.innerHTML = `<div class="brand-row shell">
    <div class="brand"><a class="brand-name" href="#home" aria-label="DSC Flow, главная">DSC <b>Flow</b></a>
      <span class="mascot" aria-hidden="true"><img src="/src/cat.png" alt=""></span></div>
    <details class="account"${wasOpen ? ' open' : ''}>
      <summary class="icon-button menu-button" aria-label="Меню профиля">${icon('menu')}</summary>
      <div class="account-panel glass">
        <label for="profile">Демо-профиль</label>
        <select id="profile">${state.users.filter(person => !person.archived).map(person =>
          option(person.id, `${person.name} · ${person.department}`, actor().id)).join('')}</select>
        <small>${roleNames[actor().role]}</small>
        <div class="theme-switch" aria-label="Тема">
          ${['Светлая', 'Тёмная'].map((name, index) => {
            const theme = index === 0 ? 'light' : 'dark'
            return `<button type="button" data-action="theme" data-value="${theme}"
              aria-pressed="${document.documentElement.dataset.theme === theme}">${name}</button>`
          }).join('')}
        </div>
      </div>
    </details></div>
    ${route.page === 'home' ? tabBar(homeTabs, homeTab)
      : route.page === 'project' ? tabBar(projectTabs, projectTab) : ''}`
}

function tile(label, iconName, href) {
  return `<a class="tile glass" href="${href}"><span class="tile-symbol">${icon(iconName, 40)}</span>
    <span class="tile-label">${label}</span></a>`
}

function renderHome() {
  if (homeTab === 'home') {
    return `<div class="home-overview"><div class="home-shortcuts tiles">
      ${tile('Проекты', 'folder', '#projects')}
      ${tile('Календарь', 'calendar', '#calendar')}
      ${actor().role !== 'member' ? tile('Панель управления', 'sliders', '#admin') : ''}
    </div>${recent()}</div>`
  }
  const tasks = state.clubTasks
  if (homeTab === 'history') return heading(homeTabs.history) + history()
  const title = heading(homeTabs[homeTab], '', button(icon('plus') + ' Новая задача', 'task-form', 'button primary'))
  if (homeTab === 'backlog') return title + backlog(tasks.filter(task => task.inBacklog && !task.archivedAt))
  const archived = tasks.filter(task => task.archivedAt)
  return `${title}${board(tasks.filter(task => !task.inBacklog && !task.archivedAt))}
    <details class="archive-section glass" data-disclosure="club-archive"${expandedClubArchive ? ' open' : ''}>
      <summary>${icon('archive')} Архив поручений <span class="count">${archived.length}</span></summary>
      <div class="archive-content">${taskList(archived, null, 'В архиве пока нет поручений.')}</div>
    </details>`
}

function renderCategories() {
  return `${heading('Проекты', '#home')}<div class="category-tiles tiles">
    ${categories.map(category => tile(escape(category), categoryIcons[category], pathTo('category', category))).join('')}
  </div>`
}

function renderProjectList(category) {
  const canCreate = canJoinProject(actor(), category)
  return `${heading(category, '#projects', button(icon('search'), 'search', 'icon-button', '', 'Поиск по проектам') +
    (canCreate ? button(icon('plus') + ' Новый проект', 'project-form', 'button primary') : ''))}
    ${searchOpen ? `<label class="search glass">${icon('search')}<input type="search" id="project-search"
      aria-label="Поиск по проектам" placeholder="Найти проект" value="${escape(searchQuery)}"></label>` : ''}
    <div id="project-list">${projectList(category)}</div>`
}

function projectList(category) {
  const query = searchQuery.trim().toLocaleLowerCase('ru')
  const projects = state.workspaces.filter(project => project.department === category &&
    [project.name, project.description, personName(project.leadId)].some(value => (value ?? '').toLocaleLowerCase('ru').includes(query)))
  const compare = (a, b) => sort.direction * (sort.key === 'name'
    ? a.name.localeCompare(b.name, 'ru') : String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))
  const rows = projects.filter(project => !project.archivedAt).sort(compare)
  const archived = projects.filter(project => project.archivedAt).sort(compare)
  const sortButton = (label, key) => button(label + ' ' + (sort.key !== key ? '↕' : sort.direction === 1 ? '↑' : '↓'),
    'sort', 'sort-button', key)
  return `<div class="project-table"><div class="project-columns">
    ${sortButton('Название', 'name')}<span>Лид</span><span>Статус</span>${sortButton('Дата создания', 'date')}
    </div>${rows.length ? rows.map(projectRow).join('') : empty('Проекты не найдены.')}</div>
    <details class="archive-section glass" data-disclosure="projects"${expandedProjects ? ' open' : ''}>
      <summary>${icon('archive')} Архив проектов <span class="count">${archived.length}</span></summary>
      <div class="archive-content">${archived.length ? archived.map(projectRow).join('') : empty('Архив пока пуст.')}</div>
    </details>`
}

function projectRow(project) {
  const done = project.status === 'done'
  const canArchive = done && !project.archivedAt && actor().id === project.leadId
  return `<article class="project-row card-surface glass">
    <div><a class="row-title card-link" href="${pathTo('project', project.id)}">${escape(project.name)}</a>
      ${project.description ? `<p>${escape(project.description)}</p>` : ''}</div>
    <span class="person"><span class="avatar" aria-hidden="true">${escape(personName(project.leadId).slice(0, 1))}</span>
      ${escape(personName(project.leadId))}</span>
    <span class="badge ${done ? 'finished' : 'active'}">${done ? 'Завершён' : 'Активен'}</span>
    <div class="project-date"><time>${formatFullDate(project.createdAt)}</time>
      ${canArchive ? button(icon('archive', 16) + ' В архив', 'archive-project', 'text-button card-action', project.id) : ''}</div>
  </article>`
}

function renderProject(project) {
  const lead = canEditProject(actor(), project)
  const shown = selectedSprint(project)
  const actions = lead ? (projectTab === 'board' ? button('Редактировать проект', 'project-form') : '') +
    (projectTab === 'backlog' || (projectTab === 'board' && shown && ['active', 'planned'].includes(shown.status))
      ? button(icon('plus') + ' Новая задача', 'task-form', 'button primary') : '') : ''
  const title = heading(project.name, pathTo('category', project.department), actions, project.description)
  if (projectTab === 'backlog') return title + backlog(project.tasks.filter(task => !task.sprintId && task.status !== 'done'), project)
  if (projectTab === 'graph') return title + renderTaskGraph(project)
  if (projectTab === 'history') return title + history(project)
  const panel = shown
    ? `${['done', 'planned'].includes(shown.status) ? `<div class="archive-view"><span>
      ${shown.status === 'done' ? 'Спринт из архива' : 'Запланирован'} · ${escape(shown.name)}</span>
      ${currentSprint(project) ? button('К текущему спринту', 'sprint-view', 'text-button') : ''}</div>` : ''}
      ${board(project.tasks.filter(task => task.sprintId === shown.id), project)}`
    : sprintEmptyState(project, lead)
  return `${title}<div class="project-layout"><div>${panel}</div>${sprintSidebar(project, shown, lead)}</div>`
}

function renderTaskGraph(project) {
  const { levels, edges, parents, independent, unresolved } = taskGraph(project.tasks)
  if (!project.tasks.length) return empty('Граф появится после создания задач.')
  const tasks = new Map(project.tasks.map(task => [task.id, task]))
  const node = task => {
    const predecessors = parents.get(task.id)?.map(id => tasks.get(id).name)
    return `<button type="button" class="graph-node glass${deadlineClass(task)}" data-action="task-detail"
      data-value="${escape(taskKey(project, task))}" data-node="${escape(task.id)}">
      <strong>${escape(task.name)}</strong><span class="graph-status">
        <span class="status-dot ${escape(task.status)}"></span>${statusName(task)}</span>
      ${taskDeadlineState(task) ? deadline(task) : ''}
      ${predecessors ? `<span class="visually-hidden">Зависит от задач: ${escape(predecessors.join(', '))}</span>` : ''}
    </button>`
  }
  const linked = unresolved.length ? [...levels, unresolved] : levels
  const layerById = new Map(linked.flatMap((layer, index) => layer.map(task => [task.id, index])))
  const resolvedIds = new Set(levels.flatMap(layer => layer.map(task => task.id)))
  const graphEdges = edges.filter(({ to }) => resolvedIds.has(to))
  const hasLongEdges = graphEdges.some(({ from, to }) => layerById.get(to) - layerById.get(from) > 1)
  return `<section class="task-graph glass" aria-label="Граф задач">
    ${linked.length ? `<p class="muted">Стрелка ведёт от задачи-предшественника к зависимой задаче.</p>
      <div class="graph-scroll" tabindex="0" aria-label="Связи задач">
        <div class="graph-layout${hasLongEdges ? ' graph-long-edges' : ''}">
          <svg class="graph-edges" aria-hidden="true"><defs><marker id="graph-arrow" markerWidth="7" markerHeight="7"
            refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L6 3.5 L0 7Z"/></marker></defs>
            ${graphEdges.map(({ from, to }) =>
              `<path data-from="${escape(from)}" data-to="${escape(to)}" data-span="${layerById.get(to) - layerById.get(from)}"
                marker-end="url(#graph-arrow)"/>`).join('')}
          </svg>
          ${linked.map(layer => `<div class="graph-level">${layer.map(node).join('')}</div>`).join('')}
        </div>
      </div>
      ${unresolved.length ? '<p class="muted">Часть связей образует цикл. Предшественники указаны в описании задач.</p>' : ''}
    ` : ''}
    ${independent.length ? `<div class="graph-independent"><h2>Без зависимостей</h2>
      <div>${independent.map(node).join('')}</div></div>` : ''}
  </section>`
}

function drawGraphEdges(layout) {
  const origin = layout.getBoundingClientRect()
  const nodes = new Map([...layout.querySelectorAll('[data-node]')].map(node =>
    [node.dataset.node, node.getBoundingClientRect()]))
  let lane = 0
  for (const edge of layout.querySelectorAll('[data-from]')) {
    const from = nodes.get(edge.dataset.from)
    const to = nodes.get(edge.dataset.to)
    const x1 = from.right - origin.left + 2
    const x2 = to.left - origin.left - 3
    const y1 = from.top - origin.top + from.height / 2
    const y2 = to.top - origin.top + to.height / 2
    const bend = (x1 + x2) / 2
    if (Number(edge.dataset.span) > 1) {
      const top = 14 + (lane++ % 5) * 5
      edge.setAttribute('d', `M${x1} ${y1} H${x1 + 12} Q${x1 + 18} ${y1} ${x1 + 18} ${y1 - 6}
        V${top + 6} Q${x1 + 18} ${top} ${x1 + 24} ${top} H${x2 - 24}
        Q${x2 - 18} ${top} ${x2 - 18} ${top + 6} V${y2 - 6}
        Q${x2 - 18} ${y2} ${x2 - 12} ${y2} H${x2}`)
    } else {
      edge.setAttribute('d', `M${x1} ${y1} C${bend} ${y1} ${bend} ${y2} ${x2} ${y2}`)
    }
  }
}

function sprintEmptyState(project, canAddSprint) {
  const noSprints = !project.sprints.length
  const text = noSprints && canAddSprint ? 'Создайте свой первый спринт!'
    : noSprints ? 'В проекте пока нет спринтов' : 'Сейчас нет активного спринта'
  if (canAddSprint) {
    return button(icon('calendar', 36) + `<strong>${text}</strong>` +
      (noSprints ? '' : '<span>Создать спринт</span>'), 'sprint-form', 'first-sprint first-sprint-action glass')
  }
  return `<div class="first-sprint glass">${icon('calendar', 36)}<h2>${text}</h2></div>`
}

function sprintSidebar(project, shown, lead) {
  const current = currentSprint(project)
  const archived = project.sprints.filter(sprint => sprint.status === 'done').sort((a, b) => b.start.localeCompare(a.start))
  const planned = project.sprints.filter(sprint => sprint.status === 'planned').sort((a, b) => a.start.localeCompare(b.start))
  return `<aside class="sprint-sidebar" aria-label="Спринты"><div class="sprint-heading"><h2>Спринты</h2>
    ${lead ? button(icon('plus'), 'sprint-form', 'icon-button', '', 'Добавить спринт') : ''}</div>
    ${current ? `<article class="sprint-card glass card-surface${shown === current ? ' current' : ''}"><div>
      <p class="sprint-state">Активный спринт</p>
      <h3>${button(escape(current.name), 'sprint-view', 'sprint-title card-link', current.id)}</h3>
      <p>${dateRange(current)}</p></div>
      ${lead ? `<details class="sprint-menu card-action"><summary class="icon-button" aria-label="Действия спринта">•••</summary>
        <div class="menu-popover glass">${button('Завершить спринт', 'finish-sprint', 'menu-action', current.id)}</div></details>`
        : ''}</article>` : ''}
    ${planned.length ? `<section class="sprint-planned"><h3>Запланированные</h3>
      <div class="sprint-archive">${planned.map((sprint, index) => `<div class="sprint-plan glass">
        ${sprintRecord(sprint, shown)}
        ${!current && lead && index === 0 ? button('Начать спринт', 'start-sprint', 'text-button', sprint.id) : ''}
      </div>`).join('')}</div></section>` : ''}
    <details class="archive-section glass" data-disclosure="sprints"${expandedSprints ? ' open' : ''}>
      <summary>${icon('archive')} Архив спринтов <span class="count">${archived.length}</span></summary>
      <div class="archive-content sprint-archive">${archived.length ? archived.map(sprint => sprintRecord(sprint, shown)).join('')
        : empty('Завершённых спринтов пока нет.')}</div>
    </details></aside>`
}

function sprintRecord(sprint, shown) {
  return `<button type="button" class="sprint-record" data-action="sprint-view" data-value="${escape(sprint.id)}"
    aria-pressed="${shown === sprint}"><strong>${escape(sprint.name)}</strong>
    <span>${dateRange(sprint)}</span></button>`
}

function board(tasks, project = null) {
  const sorted = [...tasks].sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
  return `<div class="board-wrapper"><div class="board">${flowStatuses.map(status => {
    const cards = sorted.filter(task => task.status === status.id)
    return `<section class="board-column glass" data-status="${status.id}" aria-label="${status.name}">
      <header class="column-heading"><span class="status-dot ${status.id}"></span><h2>${status.name}</h2>
        <span class="count">${cards.length}</span></header>
      <div class="column-cards">${cards.length ? cards.map(task => taskCard(task, project)).join('') :
        '<p class="column-empty">Пока нет задач</p>'}</div></section>`
  }).join('')}</div></div>`
}

const deadlineLabels = { urgent: 'Меньше суток', overdue: 'Просрочено' }

function deadlineClass(task) {
  return taskDeadlineState(task) ? ' deadline-alert' : ''
}

function deadline(task) {
  const label = deadlineLabels[taskDeadlineState(task)]
  return task.due ? `<time datetime="${escape(task.due)}"${label ? ' class="deadline-time"' : ''}>
    ${formatDate(task.due)}${label ? ` · ${label}` : ''}</time>` : 'Без срока'
}

function taskCard(task, project) {
  const draggable = flowStatuses.some(status => status.id !== task.status && !taskMoveError(actor(), task, project, status.id))
  const archive = !project && task.status === 'done' && canManageClubTask(actor(), task)
  return `<article class="task-card card-surface${deadlineClass(task)}" data-card="${escape(taskKey(project, task))}" draggable="${draggable}">
    <div class="task-card-top">${button(`<span>${escape(task.name)}</span>`, 'task-detail', 'card-title card-link', taskKey(project, task))}
      ${draggable ? '<span class="grip" aria-hidden="true">⠿</span>' : ''}</div>
    <div class="task-meta"><span>${escape(shortName(task.assigneeId))}</span>
      ${task.due ? deadline(task)
        : task.updatedAt ? `<span>${relativeDate(task.updatedAt)}</span>` : ''}</div>
    ${archive ? button(icon('archive', 16) + ' В архив', 'archive-task', 'text-button card-action', task.id) : ''}</article>`
}

function backlog(tasks, project = null) {
  const sprint = project && currentSprint(project)
  return taskList(tasks, project, 'В бэклоге пока нет задач.', task => {
    const canSchedule = project ? sprint && canEditProject(actor(), project)
      : canScheduleClubTask(actor(), task)
    return canSchedule ? button(project ? 'В спринт' : 'На доску', 'schedule-task', 'button card-action', task.id) : ''
  }, 'backlog')
}

function empty(message) {
  return `<p class="empty glass">${message}</p>`
}

function taskList(tasks, project, message, action = () => '', itemIcon = 'task') {
  if (!tasks.length) return empty(message)
  return `<ul class="task-list glass">${tasks.map(task => `<li class="card-surface${deadlineClass(task)}" data-task-row="${escape(taskKey(project, task))}"><div class="list-copy">${listIcon(itemIcon)}
    <div>${button(escape(task.name), 'task-detail', 'row-title card-link', taskKey(project, task))}
      <p>${escape(personName(task.assigneeId))} · ${deadline(task)}</p></div></div>
    ${action(task)}</li>`).join('')}</ul>`
}

function listIcon(name) {
  return `<span class="list-icon" data-icon="${name}">${icon(name, 19)}</span>`
}

function relativeDate(value) {
  const date = dayKey(new Date(value))
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  return date === dayKey() ? 'Сегодня' : date === dayKey(yesterday) ? 'Вчера' : formatDate(value)
}

function findTask(ref) {
  const divider = ref.indexOf(':')
  const id = ref.slice(divider + 1)
  const project = state.workspaces.find(item => item.id === ref.slice(0, divider))
  const task = (project ? project.tasks : state.clubTasks).find(item => item.id === id)
  return { task, project }
}

function recent() {
  const rows = recentTasksFor(state, actor().id).map(item =>
    ({ ...findTask((item.workspaceId ?? '') + ':' + item.taskId), at: item.at })).filter(item => item.task)
  return `<section class="recent"><h2>Недавние задачи</h2><p>За последнюю неделю</p>
    ${rows.length ? `<ul class="task-list glass">${rows.map(({ task, project, at }) =>
      `<li class="card-surface${deadlineClass(task)}"><div class="list-copy">${listIcon('task')}<div>
        <a class="row-title card-link" href="${project ? pathTo('project', project.id)
          : tabPath(null, task.inBacklog ? 'backlog' : 'board')}">${escape(task.name)}</a>
        <p>${escape(project?.name ?? (task.inBacklog ? 'Быстрый бэклог' : 'Быстрая доска'))}
          ${taskDeadlineState(task) ? ' · ' + deadline(task) : ''}</p></div></div>
        <span class="recent-meta"><time>${relativeDate(at)}</time>${icon('chevron', 16)}</span></li>`).join('')}</ul>`
      : empty('Здесь будут задачи, которые ты открывал или менял.')}</section>`
}

function history(project) {
  const events = state.history.filter(event => event.workspaceId === (project?.id ?? null))
  return events.length ? `<ul class="task-list history-list glass">${events.map(event => `<li><div class="list-copy">${listIcon(historyEventIcon(event))}
    <div><strong>${escape(event.description)}</strong><p>${escape(personName(event.actorId))}</p></div></div>
    ${historyTime(event.at)}</li>`).join('')}</ul>` : empty('Здесь появятся изменения задач и спринтов.')
}

function historyTime(value) {
  const date = new Date(value)
  if (!value || !Number.isFinite(date.getTime())) return '<span class="muted">Время неизвестно</span>'
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const day = dayKey(date)
  const label = day === dayKey(today) ? 'Сегодня'
    : day === dayKey(yesterday) ? 'Вчера' : fullDateFormatter.format(date)
  return `<time datetime="${date.toISOString()}"><span>${label}</span>
    <span>${timeFormatter.format(date)}</span></time>`
}

function renderCalendar() {
  const year = calendar.getFullYear()
  const month = calendar.getMonth()
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7
  const days = new Date(year, month + 1, 0).getDate()
  const entries = [
    ...state.clubTasks.filter(task => !task.archivedAt).map(task => ({ task, project: null })),
    ...state.workspaces.filter(project => !project.archivedAt).flatMap(project =>
      project.tasks.map(task => ({ task, project }))),
  ].filter(({ task }) => task.assigneeId === actor().id && task.due && task.status !== 'done')
  const rows = Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, index) => {
    const date = new Date(year, month, index - offset + 1)
    if (date.getMonth() !== month) return '<div class="calendar-padding" aria-hidden="true"></div>'
    const key = dayKey(date)
    return `<div class="calendar-day${key === dayKey() ? ' today' : ''}"><time datetime="${key}">${date.getDate()}</time>
      ${entries.filter(({ task }) => task.due === key).map(({ task, project }) =>
        button(escape(task.name), 'task-detail', 'calendar-task' + deadlineClass(task), taskKey(project, task))).join('')}</div>`
  })
  return `${heading('Календарь', '#home')}
    <section class="calendar glass"><div class="calendar-toolbar"><h2>${monthFormatter.format(first)}</h2>
      <div class="actions">${button('‹', 'change-month', 'icon-button', '-1', 'Предыдущий месяц')}
        ${button('›', 'change-month', 'icon-button', '1', 'Следующий месяц')}</div></div>
      <div class="calendar-grid">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(day =>
        `<span class="weekday">${day}</span>`).join('')}${rows.join('')}</div></section>`
}

const option = (value, label, active) =>
  `<option value="${escape(value)}"${active === value ? ' selected' : ''}>${escape(label)}</option>`
const field = (label, input) => `<label class="field"><span>${label}</span>${input}</label>`
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${escape(value)}">`
const nameField = value => field('Название', `<input name="name" value="${escape(value)}" maxlength="100" required autofocus>`)
const descriptionField = value => field('Описание · необязательно', `<textarea name="description" rows="3" maxlength="1000">${escape(value)}</textarea>`)
const personOptions = (people, active) => people.map(person => option(person.id, person.name, active)).join('')
const assigneePicker = (people, current) => `<select name="assigneeId">
  ${option('', 'Без исполнителя', current ?? '')}${personOptions(people, current)}</select>`
const pdfField = (label, required = false) => field(label,
  `<input type="file" name="pdf" accept=".pdf,application/pdf"${required ? ' required' : ''}>`)

function openPdfDatabase() {
  pdfDatabase ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('dsc-flow-attachments', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('pdfs')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Не удалось открыть хранилище PDF в браузере.'))
  }).catch(error => {
    pdfDatabase = null
    throw error
  })
  return pdfDatabase
}

async function usePdfStore(mode, operation) {
  const database = await openPdfDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('pdfs', mode)
    const request = operation(transaction.objectStore('pdfs'))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(new Error('Не удалось сохранить или прочитать PDF в браузере.'))
  })
}

async function savePdf(file) {
  if (!file || !file.name) return undefined
  if (file.size > maxPdfSize || await file.slice(0, 5).text() !== '%PDF-') {
    throw new Error('Выберите PDF-файл размером до 15 МБ.')
  }
  const attachment = { id: crypto.randomUUID(), name: file.name, size: file.size }
  await usePdfStore('readwrite', store => store.add(file.slice(0, file.size, 'application/pdf'), attachment.id))
  return attachment
}

function discardPdf(attachment) {
  if (attachment) usePdfStore('readwrite', store => store.delete(attachment.id)).catch(() => {})
}

async function downloadPdf(ref) {
  const attachment = findTask(ref).task?.attachment
  if (!attachment) return
  try {
    const pdf = await usePdfStore('readonly', store => store.get(attachment.id))
    if (!pdf) throw new Error('Этот PDF недоступен в текущем браузере.')
    const url = URL.createObjectURL(pdf)
    const link = document.createElement('a')
    link.href = url
    link.download = attachment.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
  } catch (error) {
    notify(error.message)
  }
}

function renderAdmin() {
  const profile = actor()
  const title = heading('Панель управления', '#home')
  if (profile.role === 'member') return title + empty('Раздел доступен хэдам.')
  const clubHead = profile.role === 'club-head'
  const members = state.users.filter(person => !person.archived && person.role === 'member')
  const departmentChoices = clubHead ? departments : [profile.department]
  return `${title}<div class="admin-grid"><section class="admin-panel glass"><h2>Назначить департамент</h2>
    <form data-type="changeDepartment" class="stack">
      ${field('Участник', `<select name="memberId" required>${personOptions(members)}</select>`)}
      ${field('Департамент', `<select name="department">${departmentChoices.map(department => option(department, department)).join('')}</select>`)}
      <button class="button primary">Назначить</button></form></section>
    ${clubHead ? `<section class="admin-panel glass"><h2>Хэды департаментов</h2>
      ${departments.map(department => {
        const people = state.users.filter(person => !person.archived && person.role !== 'club-head' && person.department === department)
        const head = people.find(person => person.role === 'department-head')
        return people.length ? `<form class="head-form" data-type="setDepartmentHead">
          ${hidden('department', department)}${field(escape(department),
            `<select name="memberId">${personOptions(people, head?.id)}</select>`)}
          <button class="button">Сохранить</button></form>`
          : `<p class="muted">${escape(department)} · нет участников</p>`
      }).join('')}</section>` : ''}</div>`
}

function render() {
  const route = getRoute()
  renderHeader(route)
  content.innerHTML = ({
    home: renderHome,
    projects: renderCategories,
    category: () => renderProjectList(route.category),
    project: () => renderProject(route.project),
    calendar: renderCalendar,
    admin: renderAdmin,
  })[route.page]()
  graphObserver?.disconnect()
  const layout = content.querySelector('.graph-layout')
  if (layout) {
    drawGraphEdges(layout)
    graphObserver ??= new ResizeObserver(entries => drawGraphEdges(entries[0].target))
    graphObserver.observe(layout)
  }
}

function showDialog(title, body) {
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${escape(title)}</h2>
    ${button('×', 'close-dialog', 'icon-button', '', 'Закрыть')}</div>${body}
    <p id="form-error" class="form-error" role="alert"></p>`
  if (!dialog.open) dialog.showModal()
}

function showForm(title, type, fields, label = 'Сохранить', extra = '') {
  showDialog(title, `<form class="stack" data-type="${type}">${fields}
    <div class="dialog-actions">${extra}${button('Отмена', 'close-dialog')}
      <button class="button primary">${label}</button></div></form>`)
}

function projectForm(project, category) {
  const choices = project ? projectCategories : projectCategories.filter(item => canJoinProject(actor(), item))
  showForm(project ? 'Редактировать проект' : 'Новый проект', project ? 'updateWorkspace' : 'createWorkspace',
    nameField(project?.name) + descriptionField(project?.description) +
    field('Категория проекта', `<select name="department" id="edit-category">${choices.map(item =>
      option(item, item, project?.department ?? category)).join('')}</select>`) +
    (project ? field('Лид проекта', '<select name="leadId" id="edit-lead" required></select>') : ''),
    project ? 'Сохранить проект' : 'Создать проект',
    project ? button('Команда', 'team-form', 'text-button') + button('Завершить проект', 'confirm-project', 'text-button') : '')
  if (project) fillLeadOptions(project, project.department)
}

function fillLeadOptions(project, category) {
  const picker = dialog.querySelector('#edit-lead')
  const previous = picker.value || project.leadId
  const visible = state.users.filter(person => category === project.department
    ? project.memberIds.includes(person.id) && !person.archived : canJoinProject(person, category))
  const valid = visible.some(person => person.id === previous)
  picker.innerHTML = (valid ? '' : '<option value="" selected disabled>Выберите нового лида</option>') +
    personOptions(visible, previous)
}

function teamForm(project) {
  const available = state.users.filter(person => canJoinProject(person, project.department) && !project.memberIds.includes(person.id))
  const members = project.memberIds.map(id => `<li>${escape(personName(id))}
    ${id === project.leadId ? '<span class="badge active">Лид</span>' : ''}</li>`).join('')
  showDialog('Команда проекта', `<ul class="team-list">${members}</ul>${available.length
    ? `<form data-type="addMember" class="stack">${field('Участник', `<select name="memberId">${personOptions(available)}</select>`)}
        <button class="button primary">Добавить в команду</button></form>` : ''}`)
}

function sprintForm(project) {
  const earliest = nextSprintStart(project.sprints)
  const start = earliest > dayKey() ? earliest : dayKey()
  const end = dateValue(start)
  end.setDate(end.getDate() + 6)
  showForm('Новый спринт', 'createSprint', nameField() + `<div class="form-row">
    ${field('Начало', `<input type="date" name="start" min="${earliest}" value="${start}" required>`)}
    ${field('Окончание', `<input type="date" name="end" min="${start}" value="${dayKey(end)}" required>`)}</div>`,
  'Создать спринт')
}

function taskForm(project) {
  const people = taskAssignees(state, actor(), project)
  if (!people) return
  const sprint = project && projectTab === 'board' && selectedSprint(project)
  showForm('Новая задача', project ? 'createTask' : 'createClubTask', nameField() + descriptionField() +
    `<div class="form-row">${field('Исполнитель · необязательно', assigneePicker(people))}
    ${field('Дедлайн · необязательно', '<input type="date" name="due">')}</div>` +
    pdfField('ТЗ в PDF · необязательно, до 15 МБ') +
    (project ? hidden('sprintId', sprint?.id ?? '') : hidden('inBacklog', homeTab === 'backlog')) +
    (project?.tasks.length ? `<details class="task-dependencies"><summary>Зависимости</summary>
      ${project.tasks.map(task => `<label><input type="checkbox" name="dependencies" value="${escape(task.id)}">
        ${escape(task.name)}</label>`).join('')}</details>` : ''), 'Создать задачу')
}

function showTask(ref, track = true) {
  const { task, project } = findTask(ref)
  if (!task) return
  if (track) {
    rememberRecentTask(state, actor().id, { workspaceId: project?.id ?? null, taskId: task.id })
    localStorage.setItem(storageKey, JSON.stringify(state))
  }
  const pending = project ? blockers(project, task) : []
  const people = taskAssignees(state, actor(), project, task)
  const taskFields = hidden('taskId', task.id) + hidden('workspaceId', project?.id ?? '')
  openTaskRef = ref
  const choices = flowStatuses.filter(status => status.id !== task.status && !taskMoveError(actor(), task, project, status.id))
  showDialog(task.name, `${task.description ? `<p>${escape(task.description)}</p>` : ''}
    <dl class="task-details"><dt>Исполнитель</dt><dd>${escape(personName(task.assigneeId))}</dd>
      <dt>Статус</dt><dd>${statusName(task)}</dd><dt>Дедлайн</dt><dd>${deadline(task)}</dd></dl>
    ${pending.length ? `<p class="muted">Ожидает задач: ${pending.map(item => escape(item.name)).join(', ')}.</p>` : ''}
    ${people ? `<form class="task-assignee" data-type="assignTask">${taskFields}
      ${field(task.assigneeId ? 'Сменить исполнителя' : 'Назначить исполнителя', assigneePicker(people, task.assigneeId))}
      <button class="button">Сохранить</button>
    </form>` : ''}
    ${task.attachment || canAttachTaskPdf(actor(), task, project) ? `<section class="task-attachment">
      <h3>ТЗ в PDF</h3>
      ${task.attachment ? button(icon('file', 18) + escape(task.attachment.name), 'download-pdf', 'text-button', ref,
        'Скачать ' + task.attachment.name) : ''}
      ${canAttachTaskPdf(actor(), task, project) ? `<form class="stack" data-type="attachTaskPdf">
        ${taskFields}
        ${pdfField(task.attachment ? 'Заменить PDF · до 15 МБ' : 'Прикрепить PDF · до 15 МБ', true)}
        <button class="button">${task.attachment ? 'Заменить PDF' : 'Прикрепить PDF'}</button>
      </form>` : ''}
    </section>` : ''}
    ${choices.length ? `<form class="stack" data-type="moveTask">${taskFields}
      ${field('Переместить в', `<select name="status">${choices.map(status =>
        option(status.id, status.name)).join('')}</select>`)}<button class="button primary">Переместить</button></form>` : ''}`)
}

function renderLocation() {
  const { project, taskId, tab } = getRoute()
  if (!taskId) {
    if (project && Object.hasOwn(projectTabs, tab)) projectTab = tab
    if (!project && Object.hasOwn(homeTabs, tab)) homeTab = tab
    return render()
  }
  const ref = (project?.id ?? '') + ':' + taskId
  const { task } = findTask(ref)
  if (!task) return render()
  if (project) {
    projectTab = task.sprintId ? 'board' : 'backlog'
    viewedSprintId = task.sprintId ?? null
  } else {
    homeTab = task.inBacklog ? 'backlog' : 'board'
    expandedClubArchive = Boolean(task.archivedAt)
  }
  render()
  const key = CSS.escape(ref)
  content.querySelector(`[data-card="${key}"], [data-task-row="${key}"]`)?.scrollIntoView({
    block: 'nearest', inline: 'nearest',
  })
  showTask(ref)
}

function notify(message) {
  notice.textContent = message
  notice.classList.add('visible')
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => notice.classList.remove('visible'), 3200)
}

function commit(action, success = 'Изменения сохранены') {
  try {
    const next = structuredClone(state)
    const result = applyFlowAction(next, actor().id, action)
    localStorage.setItem(storageKey, JSON.stringify(next))
    state = next
    if (success) notify(success)
    return result
  } catch (error) {
    const target = dialog.open && dialog.querySelector('#form-error')
    if (target) target.textContent = error.message
    else notify(error.message)
    return null
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme
  localStorage.setItem('dsc-flow-theme', theme)
}

document.addEventListener('click', event => {
  const control = event.target.closest('button[data-action]')
  if (!control) {
    if (!event.target.closest('.account')) header.querySelector('.account')?.removeAttribute('open')
    if (event.target.closest('.brand-name') && getRoute().page === 'home') {
      homeTab = 'home'
      render()
      window.scrollTo(0, 0)
    }
    return
  }
  const { action, value } = control.dataset
  const route = getRoute()
  const { project } = route
  switch (action) {
    case 'tab':
      location.hash = tabPath(project, value)
      return
    case 'theme':
      applyTheme(value)
      break
    case 'search':
      searchOpen = !searchOpen
      if (!searchOpen) searchQuery = ''
      render()
      if (searchOpen) document.querySelector('#project-search')?.focus()
      return
    case 'sort':
      sort = { key: value, direction: sort.key === value ? -sort.direction : value === 'name' ? 1 : -1 }
      break
    case 'project-form':
      if (!project || (projectTab === 'board' && canEditProject(actor(), project))) projectForm(project, route.category)
      return
    case 'team-form': return teamForm(project)
    case 'sprint-form': return sprintForm(project)
    case 'task-form': return taskForm(project)
    case 'task-detail': return showTask(value)
    case 'download-pdf': return downloadPdf(value)
    case 'close-dialog': return dialog.close()
    case 'change-month':
      calendar = new Date(calendar.getFullYear(), calendar.getMonth() + Number(value), 1)
      break
    case 'sprint-view':
      viewedSprintId = value || null
      break
    case 'archive-project':
      if (commit({ type: 'archiveProject', workspaceId: value }, 'Проект перенесён в архив')) expandedProjects = true
      break
    case 'archive-task':
      if (commit({ type: 'archiveClubTask', taskId: value }, 'Задача перенесена в архив')) expandedClubArchive = true
      break
    case 'schedule-task':
      commit({ type: 'scheduleTask', taskId: value, workspaceId: project?.id, sprintId: project && currentSprint(project)?.id },
        project ? 'Задача добавлена в спринт' : 'Задача добавлена на доску')
      break
    case 'start-sprint':
      if (commit({ type: 'startSprint', workspaceId: project.id, sprintId: value }, 'Спринт начат')) viewedSprintId = null
      break
    case 'finish-sprint':
      if (commit({ type: 'finishSprint', workspaceId: project.id, sprintId: value }, 'Спринт перенесён в архив')) {
        expandedSprints = true
        viewedSprintId = null
      }
      break
    case 'confirm-project':
      return showForm('Завершить проект?', 'completeWorkspace',
        '<p>Завершённый проект можно перенести в архив из списка проектов.</p>', 'Завершить')
    default: return
  }
  render()
})

document.addEventListener('change', event => {
  if (event.target.id === 'profile') {
    actorId = event.target.value
    sessionStorage.setItem('dsc-flow-profile', actorId)
    render()
    document.querySelector('#profile').focus()
  }
  if (event.target.id === 'edit-category') fillLeadOptions(getRoute().project, event.target.value)
  if (event.target.name === 'start' && event.target.form?.dataset.type === 'createSprint') {
    const end = event.target.form.elements.end
    end.min = event.target.value
    if (end.value && end.value < end.min) end.value = end.min
  }
})

document.addEventListener('input', event => {
  if (event.target.id !== 'project-search') return
  searchQuery = event.target.value
  document.querySelector('#project-list').innerHTML = projectList(getRoute().category)
})

document.addEventListener('toggle', event => {
  if (event.target.dataset.disclosure === 'projects') expandedProjects = event.target.open
  if (event.target.dataset.disclosure === 'sprints') expandedSprints = event.target.open
  if (event.target.dataset.disclosure === 'club-archive') expandedClubArchive = event.target.open
}, true)

document.addEventListener('submit', async event => {
  const form = event.target
  const { type, saving } = form.dataset
  if (!type) return
  event.preventDefault()
  if (saving) return
  const { project } = getRoute()
  const data = new FormData(form)
  const actorAtSubmit = actor().id
  const pdf = data.get('pdf')
  data.delete('pdf')
  const fields = Object.fromEntries(data)
  const oldPdf = type === 'attachTaskPdf' ? findTask((fields.workspaceId ?? '') + ':' + fields.taskId).task?.attachment : null
  let attachment
  if (pdf?.name) {
    const submitter = event.submitter
    form.dataset.saving = 'true'
    if (submitter) submitter.disabled = true
    try {
      attachment = await savePdf(pdf)
    } catch (error) {
      const target = form.isConnected && dialog.open && dialog.querySelector('#form-error')
      if (target) target.textContent = error.message
      return
    } finally {
      delete form.dataset.saving
      if (submitter) submitter.disabled = false
    }
    if (!form.isConnected || !dialog.open || actor().id !== actorAtSubmit) {
      discardPdf(attachment)
      return
    }
  }
  const result = commit({ workspaceId: project?.id, ...fields, type, attachment,
    dependencies: data.getAll('dependencies') })
  if (!result) {
    discardPdf(attachment)
    return
  }
  discardPdf(oldPdf)
  if (type === 'attachTaskPdf' || type === 'assignTask') {
    render()
    return showTask(openTaskRef, false)
  }
  if (type === 'addMember') {
    render()
    return teamForm(getRoute().project)
  }
  if (dialog.open) dialog.close()
  if (type === 'createWorkspace') location.hash = pathTo('project', result.id)
  if (type === 'createSprint') viewedSprintId = result.id
  render()
})

function clearDrag() {
  drag = null
  for (const element of content.querySelectorAll('.drop-target, .drop-ready, .dragging')) {
    element.classList.remove('drop-target', 'drop-ready', 'dragging')
  }
}

content.addEventListener('dragstart', event => {
  const card = event.target.closest('[data-card][draggable="true"]')
  if (!card || !event.dataTransfer) return
  drag = findTask(card.dataset.card)
  if (!drag.task) return clearDrag()
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', card.dataset.card)
  card.classList.add('dragging')
  for (const column of content.querySelectorAll('[data-status]')) {
    if (column.dataset.status !== drag.task.status && !taskMoveError(actor(), drag.task, drag.project, column.dataset.status)) {
      column.classList.add('drop-ready')
    }
  }
})

content.addEventListener('dragover', event => {
  const column = event.target.closest('.drop-ready')
  if (!drag || !column) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  column.classList.add('drop-target')
})

content.addEventListener('dragleave', event => {
  const column = event.target.closest('.drop-target')
  if (column && !column.contains(event.relatedTarget)) column.classList.remove('drop-target')
})

content.addEventListener('drop', event => {
  const column = event.target.closest('[data-status]')
  if (!drag || !column) return
  event.preventDefault()
  const { task, project } = drag
  const status = column.dataset.status
  clearDrag()
  if (status !== task.status && commit({ type: 'moveTask', status, workspaceId: project?.id, taskId: task.id },
    'Статус задачи обновлён')) render()
})

content.addEventListener('dragend', clearDrag)

window.addEventListener('hashchange', () => {
  homeTab = 'home'
  projectTab = 'board'
  viewedSprintId = null
  expandedSprints = false
  expandedProjects = false
  expandedClubArchive = false
  searchOpen = false
  searchQuery = ''
  sort = { key: 'date', direction: -1 }
  if (dialog.open) dialog.close()
  window.scrollTo(0, 0)
  renderLocation()
})

dialog.addEventListener('close', () => {
  if (dialog.open) return
  openTaskRef = null
  const { taskId, project } = getRoute()
  if (taskId) window.history.replaceState(null, '', tabPath(project, project ? projectTab : homeTab))
})

window.addEventListener('storage', event => {
  if (event.key !== storageKey) return
  state = readState()
  render()
})

applyTheme(localStorage.getItem('dsc-flow-theme') === 'dark' ? 'dark' : 'light')
renderLocation()
