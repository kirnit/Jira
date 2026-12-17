import {
  applyAction, blockers, belongsToDepartment, canUseCategory, canViewProject, departments, generalCategory, hackathonsCategory, isHackathon, labDepartment,
  nextSprintStart, prepareState, projectCategories, sprintStatusConflict, taskStatuses,
} from './board.js'
import { demoState, retiredDemoUserId, showcaseProjectIds } from './demo.js'
import { closeDrawer, setDrawerRoute, setupDialog, setupTabIndicator } from './interactions.js'

const storageKey = 'dsc-boards-v1'
const initialState = demoState()
function readState() {
  const saved = JSON.parse(localStorage.getItem(storageKey))
  if (!saved) return structuredClone(initialState)
  for (const person of initialState.users) {
    const existing = saved.users.find(user => user.id === person.id)
    if (existing) existing.inLab ??= person.inLab
    else saved.users.push(person)
  }
  const retired = saved.users.find(person => person.id === retiredDemoUserId)
  if (retired) retired.archived = true
  let number = Math.max(0, ...saved.workspaces.map(project => project.number))
  for (const project of initialState.workspaces) {
    if (showcaseProjectIds.includes(project.id) && !saved.workspaces.some(item => item.id === project.id)) {
      saved.workspaces.push({ ...structuredClone(project), number: ++number })
    }
  }
  const sprintStatusesBefore = saved.workspaces.flatMap(project => (project.sprints ?? []).map(sprint => sprint.status))
  const hasSubmittedDirectTasks = saved.workspaces.some(project => project.tasks?.some(task => !task.sprintId && task.status === 'review'))
  const prepared = prepareState(saved)
  const sprintStatusesAfter = prepared.workspaces.flatMap(project => (project.sprints ?? []).map(sprint => sprint.status))
  if (hasSubmittedDirectTasks || sprintStatusesAfter.some((status, index) => status !== sprintStatusesBefore[index])) {
    localStorage.setItem(storageKey, JSON.stringify(prepared))
  }
  return prepared
}

let state = readState()
const storedActorId = sessionStorage.getItem('dsc-actor')
let actorId = state.users.some(person => person.id === storedActorId && !person.archived) ? storedActorId : 'alina'
let department = 'D&M'
let dialogProjectId
let navSprint
let scope
let noticeTimer

const navigation = document.querySelector('#navigation')
const profile = document.querySelector('#profile')
const content = document.querySelector('#content')
const screen = document.querySelector('#screen')
const dialog = document.querySelector('#dialog')
const notice = document.querySelector('#notice')
const dialogUI = setupDialog(dialog)
const positionTabIndicator = setupTabIndicator(navigation)
let tabProject
let activeTab
let projectEditors
let calendarMonth = new Date()

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])

const user = id => state.users.find(person => person.id === id)
const initials = name => name.split(' ').map(word => word[0]).slice(0, 2).join('')
const selected = (value, current) => value === current ? ' selected' : ''
const option = (value, label, current) => `<option value="${escape(value)}"${selected(value, current)}>${escape(label)}</option>`
const button = (label, action, style = '', value = '') =>
  `<button type="button" class="${style}" data-action="${action}" data-value="${escape(value)}">${label}</button>`
const formatDate = date => new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  .format(new Date(date + 'T00:00:00Z')).replace('.', '')
const dateRange = ({ start, end }) => `${formatDate(start)} — ${formatDate(end)}`
const firstName = id => user(id).name.split(' ')[0]
const taskKey = (workspace, task) => `P${workspace.number}-${task.number}`
const canManage = workspace => workspace.status !== 'done' && workspace.leadId === actorId

function avatar(id) {
  const person = user(id)
  return `<span class="avatar ${person.tone}" title="${escape(person.name)}" aria-hidden="true">${escape(initials(person.name))}</span>`
}

const projectTabs = { board: 'Доска', backlog: 'Бэклог', history: 'История', materials: 'Материалы' }
const mainDepartments = [
  ['D&M', 'pen'], ['PR', 'chat'], ['SMM', 'megaphone'], ['EVENTS', 'ticket'],
]
const extraCategories = [[labDepartment, 'flask'], [hackathonsCategory, 'code'], [generalCategory, 'folder']]
const visibleFolders = () => (state.folders ?? []).filter(folder => folder.memberIds.includes(actorId))
const folderName = category => visibleFolders().find(folder => folder.id === category)?.name ?? category
const visibleProjects = () => state.workspaces.filter(project => canViewProject(state, user(actorId), project))
const periodText = (project, sprint, stage) => isHackathon(project) ? stage : sprint
const periodName = (project, sprint) => isHackathon(project) ? sprint.name.replace(/^Спринт(?=\s+\d)/i, 'Этап') : sprint.name
const historyLabel = (project, label) => isHackathon(project)
  ? label.replace('Назначен текущий спринт', 'Запущен этап').replace(/спринт(а)?/gi, (_, ending) => ending ? 'этапа' : 'этап')
  : label
const departmentIconPaths = {
  megaphone: '<path d="M3 9v6h6l10 4V5L9 9H3Zm4 6 2 5h3l-2-4.6M22 9v6"/>',
  flask: '<path d="M9 3h6m-5 0v7L4.8 19a1.4 1.4 0 0 0 1.2 2h12a1.4 1.4 0 0 0 1.2-2L14 10V3M7 16h10"/>',
  ticket: '<path d="M3 6h18v3a3 3 0 0 0 0 6v3H3v-3a3 3 0 0 0 0-6V6Zm11 2.5v1m0 2v1m0 2v1"/>',
}
const fullDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric' })
const eventTime = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const calendarMonthFormat = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' })
const calendarWeekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const calendarDateKey = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map(part => String(part).padStart(2, '0')).join('-')

const projectPath = project => '#/projects/' + encodeURIComponent(project.department) + '/' + encodeURIComponent(project.id)
const categoryPath = category => '#/projects/' + encodeURIComponent(category)
const taskValue = (workspace, task) => workspace.id + '|' + task.id
const icon = name => departmentIconPaths[name]
  ? `<svg aria-hidden="true" class="tile-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${departmentIconPaths[name]}</svg>`
  : `<span aria-hidden="true" class="tile-icon icon-${name}"></span>`

function readRoute() {
  const segments = location.hash.slice(2).split('/').map(segment => {
    try { return decodeURIComponent(segment) } catch { return '' }
  })
  const [section, category, id, tab, documentId] = segments
  if (['calendar', 'settings', 'history', 'archive'].includes(section)) return { view: section }
  if (section === 'projects') {
    if (category === labDepartment && !canUseCategory(state, user(actorId), category)) return { view: 'home' }
    if (!projectCategories.includes(category) && !visibleFolders().some(folder => folder.id === category)) return { view: 'home' }
    const project = visibleProjects().find(item => item.id === id && item.department === category)
    if (project) return { view: 'project', category, project, tab: Object.hasOwn(projectTabs, tab) ? tab : 'board', documentId }
    return { view: 'category', category }
  }
  return { view: 'home' }
}

function activeWorkspace() {
  return readRoute().project
}

function renderTabs(tabs, parent, current) {
  return Object.entries(tabs).map(([id, name]) =>
    `<a data-tab="${id}" href="${parent}${id === 'board' ? '' : '/' + id}"${id === current ? ' aria-current="page"' : ''}>${name}</a>`,
  ).join('')
}

function renderProfile() {
  profile.dataset.actor = actorId
  const currentAvatar = profile.querySelector('.avatar')
  if (currentAvatar) {
    currentAvatar.outerHTML = avatar(actorId)
    return
  }
  profile.innerHTML = `${avatar(actorId)}<div class="profile-picker">
    <label for="actor">Демо-профиль</label>
    <select id="actor">
      <button type="button"><selectedcontent></selectedcontent></button>
      ${state.users.filter(person => !person.archived).map(person =>
        `<option value="${escape(person.id)}"${selected(person.id, actorId)}><span>${escape(person.name)}</span><small> · ${escape(person.department)}</small></option>`,
      ).join('')}
    </select>
  </div>`
}

const allTasks = projects => projects.flatMap(project => project.tasks.map(task => ({ project, task })))

function render() {
  const route = readRoute()
  boardResizeObserver.disconnect()
  if (route.category) department = route.category
  if (profile.dataset.actor !== actorId) renderProfile()
  setDrawerRoute(route.view)
  const projectUrl = route.project && projectPath(route.project)
  navigation.hidden = !projectUrl
  if (projectUrl !== tabProject) {
    navigation.querySelectorAll('a').forEach(link => link.remove())
    if (projectUrl) navigation.insertAdjacentHTML('afterbegin', renderTabs(projectTabs, projectUrl, route.tab))
    positionTabIndicator()
  } else if (projectUrl && route.tab !== activeTab) {
    navigation.querySelector('[aria-current]')?.removeAttribute('aria-current')
    navigation.querySelector(`[data-tab="${route.tab}"]`).setAttribute('aria-current', 'page')
    positionTabIndicator(true)
  }
  tabProject = projectUrl
  activeTab = route.tab

  switch (route.view) {
    case 'category': screen.innerHTML = renderProjectList(route.category); break
    case 'project': screen.innerHTML = renderWorkspace(route.project, route.tab); break
    case 'calendar': screen.innerHTML = pageHeading('Календарь', '#/') + renderCalendar(); break
    case 'settings': screen.innerHTML = pageHeading('Панель управления', '#/') + '<p class="empty-state">Панель управления пока пуста.</p>'; break
    case 'history': screen.innerHTML = pageHeading('История', '#/') + renderHistory(visibleProjects()); break
    case 'archive': screen.innerHTML = pageHeading('Архив', '#/') + renderArchive(visibleProjects()); break
    default: screen.innerHTML = renderHome()
  }
  syncProjectEditors(route)
  for (const list of content.querySelectorAll('.cards')) {
    boardResizeObserver.observe(list)
    for (const card of list.children) boardResizeObserver.observe(card)
  }
}

function syncProjectEditors({ project, tab, documentId }) {
  const options = project && ['board', 'materials'].includes(tab) ? {
    project, tab, documentId, actorId, sprintId: scope,
    projectUrl: projectPath(project), isStages: isHackathon(project),
    editable: project.status === 'active' && project.memberIds.includes(actorId),
    folder: state.folders?.find(item => item.id === project.department),
    authors: Object.fromEntries(state.users.map(person => [person.id, person.name])),
  } : null
  const key = options && JSON.stringify([project.id, tab, documentId, actorId, options.editable])
  if (projectEditors && projectEditors.key === key) {
    projectEditors.options = options
    projectEditors.controller?.update(options)
    return
  }
  projectEditors?.controller?.destroy()
  projectEditors?.host.remove()
  projectEditors = undefined
  if (!options) return

  const host = document.createElement('section')
  host.className = 'project-materials'
  host.setAttribute('aria-label', 'Рабочая область проекта')
  content.append(host)
  const session = { key, host, options }
  projectEditors = session
  let attempts = 0
  const load = async () => {
    host.innerHTML = '<p class="empty-state" role="status">Загружаем рабочую область…</p>'
    try {
      const url = attempts ? `/src/project-editors.js?retry=${attempts}` : '/src/project-editors.js'
      attempts += 1
      const { mountMaterials } = await import(url)
      if (projectEditors === session) session.controller = mountMaterials(host, session.options)
    } catch (error) {
      if (projectEditors !== session) return
      console.error(error)
      host.innerHTML = '<p class="empty-state" role="status">Рабочая область не загрузилась.</p><button class="button secondary" type="button">Повторить</button>'
      host.querySelector('button').addEventListener('click', load, { once: true })
    }
  }
  void load()
}

function pageHeading(title, back, actions = '') {
  return `<div class="page-heading"><div class="page-title">
    ${back ? `<a class="back-button" href="${back}" aria-label="Назад">←</a>` : ''}
    <h1>${escape(title)}</h1></div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`
}

function tile(label, href, image) {
  return `<a class="tile" href="${href}">${icon(image)}<strong>${escape(label)}</strong></a>`
}

function renderProjectList(category) {
  const projects = visibleProjects().filter(project => project.department === category)
  const sorted = [...projects].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
  return pageHeading(folderName(category), '#/',
    canUseCategory(state, user(actorId), category) ? button('+ Новый проект', 'createWorkspace', 'button primary') : '',
  ) + (projects.length ? `<div class="project-list">
    <div class="list-columns" aria-hidden="true"><span>Название</span><span>Лид</span><span>Статус</span><span>Дата создания</span></div>
    ${sorted.map(project => `<a class="project-row" href="${projectPath(project)}">
      <span><strong>${escape(project.name)}</strong>${project.description ? `<small>${escape(project.description)}</small>` : ''}</span>
      <span class="person">${avatar(project.leadId)}${escape(user(project.leadId).name)}</span>
      <span><span class="badge ${project.status === 'done' ? 'gray' : 'green'}">${project.status === 'done' ? 'Завершён' : 'Активен'}</span></span>
      <span>${project.createdAt ? fullDate.format(new Date(project.createdAt)) : '—'}</span>
    </a>`).join('')}</div>` : '<p class="empty-state">В этом разделе пока нет проектов.</p>')
}

function renderHome() {
  const links = extraCategories.filter(([category]) => category !== labDepartment || canUseCategory(state, user(actorId), category))
  return `<h1 class="sr-only">Главная</h1>
    <div class="home-shortcuts">
      ${renderCalendar()}
      <nav class="home-project-nav" aria-label="Разделы клуба">
      <div class="home-departments">
        ${mainDepartments.map(([label, image]) => tile(label, categoryPath(label), image)).join('')}
      </div>
      <details class="project-folders">
        <summary class="folder-toggle" aria-label="Другие папки"><span aria-hidden="true">↓</span></summary>
        <div class="folder-menu">
          <div class="extra-folders">${links.map(([label, image]) => tile(label, categoryPath(label), image)).join('')}</div>
          <div class="personal-folders">
            ${visibleFolders().map(folder => `<a class="tile" href="${categoryPath(folder.id)}"><span class="folder-emoji" aria-hidden="true">${escape(folder.emoji)}</span><strong>${escape(folder.name)}</strong></a>`).join('')}
            ${button('<span class="folder-emoji" aria-hidden="true">+</span><strong>Создать папку</strong>', 'folderForm', 'tile new-folder')}
          </div>
        </div>
      </details>
      </nav>
    </div>`
}

function calendarEvents() {
  const days = new Map()
  function add(date, event) {
    if (!date) return
    if (!days.has(date)) days.set(date, [])
    days.get(date).push(event)
  }
  for (const project of visibleProjects()) {
    for (const task of project.tasks) {
      if (!task.archivedAt) add(task.due, { kind: 'Дедлайн', name: task.name, project, action: 'taskDetail', value: taskValue(project, task) })
    }
    for (const sprint of project.sprints) {
      const event = { name: periodName(project, sprint), project, action: 'openSprint', value: project.id + '|' + sprint.id }
      if (sprint.start === sprint.end) add(sprint.start, { ...event, kind: periodText(project, 'Спринт', 'Этап') })
      else {
        add(sprint.start, { ...event, kind: 'Начало' })
        add(sprint.end, { ...event, kind: 'Окончание' })
      }
    }
  }
  return days
}

function renderCalendar() {
  const year = calendarMonth.getFullYear()
  const month = calendarMonth.getMonth()
  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const dayCount = new Date(year, month + 1, 0).getDate()
  const today = calendarDateKey(new Date())
  const label = calendarMonthFormat.format(new Date(year, month, 1)).replace(/\s+г\.$/, '')
  const events = calendarEvents()
  const rows = Array.from({ length: Math.ceil((offset + dayCount) / 7) }, (_, week) => `<tr>
    ${Array.from({ length: 7 }, (_, weekday) => {
      const date = new Date(year, month, week * 7 + weekday - offset + 1)
      const key = calendarDateKey(date)
      const items = events.get(key) ?? []
      return `<td class="${date.getMonth() !== month ? 'calendar-adjacent' : ''}">
        <time class="calendar-date" datetime="${key}"${key === today ? ' aria-current="date"' : ''}>${date.getDate()}</time>
        ${items.length ? `<div class="calendar-events">
          ${items.slice(0, 2).map(event => `<button type="button" class="calendar-event" data-action="${event.action}" data-value="${escape(event.value)}"
            title="${escape(`${event.kind} · ${event.name} · ${event.project.name}`)}"><span>${escape(event.name)}</span></button>`).join('')}
          ${items.length > 2 ? button(`Ещё ${items.length - 2}`, 'calendarDay', 'calendar-more', key) : ''}
          <button type="button" class="calendar-day-summary" data-action="calendarDay" data-value="${key}" aria-label="${fullDate.format(date)} · Событий: ${items.length}">${items.length}</button>
        </div>` : ''}
      </td>`
    }).join('')}
  </tr>`).join('')
  return `<section class="club-calendar" aria-labelledby="calendar-month">
    <header class="calendar-heading">
      <svg class="calendar-icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h.01m4 0h.01m4 0h.01m-8 3h.01m4 0h.01m4 0h.01"/></svg>
      <h2 id="calendar-month" aria-live="polite">${escape(label)}</h2>
      <div class="calendar-navigation">
        ${button('Сегодня', 'calendarToday', 'button secondary')}
        <button type="button" class="button secondary" data-action="calendarShift" data-value="-1" aria-label="Предыдущий месяц"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="m12 4-6 6 6 6"/></svg></button>
        <button type="button" class="button secondary" data-action="calendarShift" data-value="1" aria-label="Следующий месяц"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="m8 4 6 6-6 6"/></svg></button>
      </div>
    </header>
    <table aria-labelledby="calendar-month">
      <thead><tr>${calendarWeekdays.map(day => `<th scope="col">${day}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </section>`
}

function renderCalendarDay(key) {
  const items = calendarEvents().get(key)
  if (!items?.length) return
  const [year, month, day] = key.split('-').map(Number)
  openDialog(fullDate.format(new Date(year, month - 1, day)), `<ul class="records">
    ${items.map(event => `<li class="record"><div>${button(escape(event.name), event.action, 'card-title', event.value)}
      <small>${escape(event.kind)} · ${escape(event.project.name)}</small></div></li>`).join('')}
  </ul>`)
}

function renderWorkspace(workspace, tab) {
  if (tab === 'materials') return pageHeading(workspace.name, categoryPath(workspace.department))
  const manager = canManage(workspace)
  const periods = periodText(workspace, 'Спринты', 'Этапы')
  const sprints = [...workspace.sprints].sort((a, b) => b.start.localeCompare(a.start))
  const selectedSprint = sprints.find(item => item.id === scope)
    ?? sprints.find(item => item.status === 'active')
    ?? [...sprints].reverse().find(item => item.status === 'planned')
    ?? sprints[0]
  scope = selectedSprint?.id
  const heading = pageHeading(workspace.name, categoryPath(workspace.department),
    button('Команда', 'team', 'button secondary') +
    (workspace.leadId === actorId ? button('Настройки', 'editWorkspace', 'button secondary') : '') +
    (manager && tab !== 'history' ? button('+ Новая задача', 'taskForm', 'button primary') : ''),
  )
  if (tab === 'backlog') return heading + renderBacklog(workspace)
  if (tab === 'history') return heading + renderHistory([workspace])
  const tasks = workspace.tasks.filter(task => (task.sprintId || null) === (scope || null) && !task.archivedAt)
  return heading + `<div class="project-layout">
    <section aria-label="Доска задач">
      ${selectedSprint ? `<div class="sprint-board-context">
        <strong>${escape(periodName(workspace, selectedSprint))}</strong><span>${dateRange(selectedSprint)}</span>
      </div>` : ''}
      ${selectedSprint?.goals ? `<p class="board-goals">${escape(selectedSprint.goals)}</p>` : ''}
      ${renderBoard(workspace, tasks)}
    </section>
    <aside class="sprint-panel" aria-label="${periods}">
      <div class="sprint-panel-heading"><h2>${periods}</h2>${manager ? button(`+<span class="sr-only"> ${periodText(workspace, 'Новый спринт', 'Новый этап')}</span>`, 'sprintForm', 'button secondary icon-button') : ''}</div>
      ${sprints.length ? `<ul class="sprint-list">${sprints.map(item => renderSprintCard(workspace, item, manager)).join('')}</ul>`
        : `<p class="empty-state">${periodText(workspace, 'Спринтов пока нет.', 'Этапов пока нет.')}</p>`}
    </aside>
  </div>`
}

function renderSprintCard(workspace, sprint, manager) {
  const current = sprint.status === 'active'
  const done = sprint.status === 'done'
  const isSelected = scope === sprint.id
  const nextStatus = current ? 'done' : 'active'
  const conflict = manager ? sprintStatusConflict(workspace, sprint, nextStatus, true) : ''
  return `<li class="sprint-card${current ? ' current' : ''}${isSelected ? ' selected-sprint' : ''}">
    <button type="button" class="sprint-link" data-action="pickSprint" data-value="${escape(sprint.id)}" aria-pressed="${isSelected}">
      <strong>${escape(periodName(workspace, sprint))}</strong><small>${dateRange(sprint)}${current ? periodText(workspace, ' · Текущий', ' · Идёт') : done ? ' · Завершён' : ''}${isSelected ? ' · <span class="sprint-viewed" aria-hidden="true">На доске</span>' : ''}</small>
    </button>
    <details class="sprint-actions"><summary aria-label="Действия · ${escape(periodName(workspace, sprint))}">•••</summary><div>
      ${manager ? `<button type="button" data-action="${current ? 'finishSprint' : 'startSprint'}" data-value="${escape(sprint.id)}"${conflict ? ' disabled' : ''}>
        ${current ? periodText(workspace, 'Завершить спринт', 'Завершить этап') : periodText(workspace, 'Сделать текущим', 'Запустить этап')}</button>
        ${conflict ? `<small>${escape(conflict)}</small>` : ''}
        ${button('Изменить даты', 'sprintDates', '', sprint.id)}` : ''}
      ${button(periodText(workspace, 'Команда спринта', 'Команда этапа'), 'sprintTeam', '', sprint.id)}
    </div></details>
  </li>`
}

function renderBoard(workspace, tasks) {
  return `<div class="board">${taskStatuses.map(status => {
    const columnTasks = tasks.filter(task => task.status === status.id)
    return `<section class="column ${status.tone}">
      <h2>${statusLabel(status)}<span class="count">${columnTasks.length}</span></h2>
      <div class="cards" role="group" aria-label="Задачи — ${escape(status.name)}">${columnTasks.length ? columnTasks.map(task => renderTask(workspace, task)).join('') : '<p class="empty">Нет задач</p>'}</div>
    </section>`
  }).join('')}</div>`
}

function updateBoardOverflow(list) {
  const maxScroll = list.scrollHeight - list.clientHeight
  list.closest('.column').classList.toggle('has-more-cards', maxScroll - list.scrollTop > 1)
  if (maxScroll > 1) list.tabIndex = 0
  else list.removeAttribute('tabindex')
}

const boardResizeObserver = new ResizeObserver(entries => {
  const lists = new Set(entries.map(({ target }) => target.closest('.cards')))
  for (const list of lists) {
    if (list?.isConnected) updateBoardOverflow(list)
  }
})

content.addEventListener('scroll', event => {
  if (event.target.matches('.cards')) updateBoardOverflow(event.target)
}, { capture: true, passive: true })

function statusLabel(status) {
  return `<span class="status-label ${status.tone}"><span class="status-dot" aria-hidden="true"></span>${status.name}</span>`
}

function blockerLabel(pending) {
  return pending.length ? `<span class="badge orange task-waiting" title="${escape(pending.map(task => task.name).join(', '))}">Заблокирована</span>` : ''
}

function dueDate(task) {
  return task.due ? `<time datetime="${escape(task.due)}" title="Срок ${escape(task.due)}">${formatDate(task.due)}</time>` : ''
}

function renderTask(workspace, task) {
  const pending = blockers(workspace, task)
  return `<article class="task-card${pending.length ? ' blocked-card' : ''}">
    <h3>${button(escape(task.name), 'taskDetail', 'card-title', taskValue(workspace, task))}</h3>
    ${blockerLabel(pending)}
    <div class="card-footer">
      <span class="person">${avatar(task.assigneeId)}${escape(firstName(task.assigneeId))}</span>
      ${dueDate(task)}
    </div>
    ${task.status === 'done' && workspace.leadId === actorId
      ? button('В архив', 'archiveTask', 'text-button archive-action', taskValue(workspace, task)) : ''}
  </article>`
}

function renderBacklog(project) {
  const backlog = project.tasks.filter(task => !task.sprintId && !task.archivedAt && task.status !== 'done')
  if (!backlog.length) return `<p class="empty-state">${periodText(project, 'Нет задач без спринта.', 'Нет задач без этапа.')}</p>`
  return `<div class="backlog">
    <div class="backlog-line backlog-heading" aria-hidden="true"><span>Задача</span><span>Исполнитель</span><span>Статус</span><span>Срок</span></div>
    <ul class="records">${backlog.map(task => `<li class="record backlog-line">
      <div class="backlog-title">
        ${button(escape(task.name), 'taskDetail', 'card-title', taskValue(project, task))}
        ${blockerLabel(blockers(project, task))}
      </div>
      <span class="backlog-person person">${avatar(task.assigneeId)}${escape(user(task.assigneeId).name)}</span>
      ${statusLabel(taskStatuses.find(item => item.id === task.status))}
      <span class="backlog-due">${dueDate(task) || '<span aria-label="Без срока">—</span>'}</span>
      <span class="backlog-action">${canManage(project) && task.status === 'todo' ? button(periodText(project, 'В спринт', 'В этап'), 'assignBacklog', 'button secondary', taskValue(project, task)) : ''}</span>
    </li>`).join('')}</ul>
  </div>`
}

function historyEntries(projects) {
  return projects.flatMap(project => (project.history ?? []).map(event => ({ project, event })))
    .sort((a, b) => b.event.at.localeCompare(a.event.at))
}

function renderHistory(projects) {
  const entries = historyEntries(projects)
  if (!entries.length) return '<p class="empty-state">Здесь появятся действия по проекту.</p>'

  const days = new Map()
  for (const entry of entries) {
    const date = new Date(entry.event.at)
    const day = date.toDateString()
    if (!days.has(day)) days.set(day, { date, entries: [] })
    days.get(day).entries.push(entry)
  }
  return Array.from(days.values(), ({ date, entries }) => `<section class="history-day">
    <h2>${fullDate.format(date)}</h2>
    <ul class="records">${entries.map(({ project, event }) => {
      const task = project.tasks.find(item => item.id === event.taskId)
      const label = historyLabel(project, event.label)
      const subjectName = label.includes('этап') && event.subject ? periodName(project, { name: event.subject }) : event.subject
      const subject = task
        ? button(escape(task.name), 'taskDetail', 'card-title', taskValue(project, task))
        : subjectName ? `<strong>${escape(subjectName)}</strong>` : ''
      return `<li class="record history-record journal-row">
        <div class="journal-event">${subject ? `${subject}<small>${escape(label)}</small>` : `<strong>${escape(label)}</strong>`}</div>
        <div class="journal-context"><span>${escape(user(event.actorId).name)}</span><small>${escape(project.name)}</small></div>
        <time datetime="${escape(event.at)}">${eventTime.format(new Date(event.at))}</time>
      </li>`
    }).join('')}</ul>
  </section>`).join('')
}

function renderArchive(projects) {
  const tasks = allTasks(projects).filter(({ task }) => task.archivedAt)
    .sort((a, b) => b.task.archivedAt.localeCompare(a.task.archivedAt))
  const sprints = projects.flatMap(project => project.sprints.filter(sprint => sprint.status === 'done').map(sprint => ({ project, sprint })))
    .sort((a, b) => b.sprint.end.localeCompare(a.sprint.end))
  return `<section class="archive-section"><h2>Задачи</h2>
    ${tasks.length ? `<ul class="records">${tasks.map(({ project, task }) => `<li class="record"><div>
      ${button(escape(task.name), 'taskDetail', 'card-title', taskValue(project, task))}<small>${escape(project.name)}</small></div>
      ${project.leadId === actorId ? button('Вернуть', 'restoreTask', 'button secondary', taskValue(project, task)) : ''}
    </li>`).join('')}</ul>` : '<p class="empty-state">Архивированных задач пока нет.</p>'}</section>
    <section class="archive-section"><h2>Спринты и этапы</h2>
    ${sprints.length ? `<ul class="records">${sprints.map(({ project, sprint }) => `<li class="record"><div>
      ${button(escape(periodName(project, sprint)), 'openSprint', 'card-title', project.id + '|' + sprint.id)}<small>${escape(project.name)}</small></div>
      <time>${dateRange(sprint)}</time>
    </li>`).join('')}</ul>` : '<p class="empty-state">Завершённых спринтов и этапов пока нет.</p>'}</section>`
}

function openDialog(title, body) {
  if (!dialogUI.canLeave()) return
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${escape(title)}</h2>
    ${button('<span aria-hidden="true">×</span><span class="sr-only">Закрыть</span>', 'close', 'close-button')}</div>
    ${body}<p class="form-error" role="alert"></p>`
  dialogUI.show()
}

function field(label, control) {
  return `<label class="field"><span>${label}</span>${control}</label>`
}

function form(type, fields, label = 'Создать') {
  return `<form data-type="${type}">${fields}
    <div class="dialog-actions">${button('Отмена', 'close', 'button secondary')}<button class="button primary">${label}</button></div>
  </form>`
}

const nameField = (name = '') => field('Название', `<input name="name" value="${escape(name)}" required maxlength="100" autofocus>`)
const descriptionField = (description = '') => field('Описание · необязательно', `<textarea name="description" rows="3" maxlength="1000">${escape(description)}</textarea>`)
const departmentLabel = person => departments.filter(item => belongsToDepartment(person, item)).join(' + ')
const memberOptions = ids => ids.map(id => option(id, `${user(id).name} · ${departmentLabel(user(id))}`, actorId)).join('')

function folderForm() {
  const candidates = state.users.filter(person => person.id !== actorId && !person.archived)
  openDialog('Новая папка', form('createFolder', nameField() +
    `<fieldset class="dependencies"><legend>Участники</legend>
      ${candidates.map(person => `<label><input type="checkbox" name="memberIds" value="${escape(person.id)}">${escape(person.name)} · ${escape(departmentLabel(person))}</label>`).join('')}
    </fieldset>`))
}

function workspaceForm(workspace) {
  const choices = [
    ...projectCategories.filter(item => (workspace && item !== labDepartment) || canUseCategory(state, user(actorId), item)),
    ...visibleFolders().map(folder => folder.id),
  ]
  const initialCategory = workspace?.department ?? (choices.includes(department) ? department : user(actorId).department)
  openDialog(workspace ? 'Редактировать проект' : 'Новый проект', form(
    workspace ? 'updateWorkspace' : 'createWorkspace',
    nameField(workspace?.name) + descriptionField(workspace?.description) +
    field('Категория проекта', `<select name="department" id="workspace-category">${choices.map(item => option(item, folderName(item), initialCategory)).join('')}</select>`) +
    (workspace ? '<div id="move-project"></div>' : ''),
    workspace ? 'Сохранить проект' : 'Создать',
  ))
}

function renderProjectMove(workspace, category) {
  const container = dialog.querySelector('#move-project')
  if (!container) return
  container.innerHTML = ''
  if (workspace.department === category) return
  const eligible = state.users.filter(person => canUseCategory(state, person, category))
  const allowedIds = new Set(eligible.map(person => person.id))
  const removed = workspace.memberIds.filter(id => !allowedIds.has(id))
  if (!allowedIds.has(workspace.leadId)) {
    container.innerHTML = field('Новый тимлид', `<select name="leadId" required>
      <option selected disabled value="">Выберите тимлида</option>
      ${memberOptions([...eligible].sort((a, b) => Number(workspace.memberIds.includes(b.id)) - Number(workspace.memberIds.includes(a.id))).map(person => person.id))}
    </select>`)
  }
  if (removed.length) container.insertAdjacentHTML('beforeend', `<p class="blocked-note">
    Из команды будут исключены ${removed.map(id => escape(user(id).name)).join(', ')}.
    Их задачи перейдут тимлиду проекта. Их роли ${periodText(workspace, 'в спринтах', 'на этапах')} будут сняты.
  </p>`)
}

function sprintDateFields(start = '', end = '', min = '') {
  const minimum = min ? ` min="${escape(min)}"` : ''
  return `<div class="field-row">
    ${field('Дата начала', `<input name="start" type="date" value="${escape(start)}" required${minimum}>`)}
    ${field('Дата окончания', `<input name="end" type="date" value="${escape(end)}" required${minimum}>`)}
  </div>`
}

function sprintForm(workspace) {
  const earliest = isHackathon(workspace) ? '' : nextSprintStart(workspace.sprints)
  const min = earliest.length === 10 ? earliest : ''
  openDialog(periodText(workspace, 'Новый спринт', 'Новый этап'), form('createSprint', nameField() + sprintDateFields('', '', min) +
    `${min ? `<p class="sprint-meta">Ближайшая дата начала — ${formatDate(min)}.</p>` : ''}
    ${field(periodText(workspace, 'Цели спринта по направлениям · необязательно', 'Цели этапа · необязательно'), '<textarea name="goals" rows="3" maxlength="1600"></textarea>')}`))
}

function taskForm(workspace) {
  const availableSprints = workspace.sprints.filter(sprint => ['planned', 'active'].includes(sprint.status))
  const selectedSprintId = availableSprints.some(sprint => sprint.id === scope) ? scope : ''
  openDialog('Новая задача', form('createTask', nameField() + descriptionField() +
    field('Направление проекта · необязательно', '<input name="track" maxlength="80">') +
    field('Исполнитель', `<select name="assigneeId">${memberOptions(workspace.memberIds)}</select>`) +
    field(periodText(workspace, 'Спринт', 'Этап'), `<select name="sprintId">${option('', periodText(workspace, 'Вне спринта', 'Вне этапа'), selectedSprintId)}
      ${availableSprints.map(item => option(item.id, periodName(workspace, item), selectedSprintId)).join('')}</select>`) +
    field('Дедлайн · необязательно', '<input name="due" type="date">') +
    (workspace.tasks.length ? `<fieldset class="dependencies"><legend>Задачи-предшественники · необязательно</legend>
      ${workspace.tasks.map(task => `<label><input type="checkbox" name="dependencies" value="${task.id}">${taskKey(workspace, task)} · ${escape(task.name)}</label>`).join('')}</fieldset>` : '')))
}

function dependencyTree(workspace, dependencies, path = new Set()) {
  const tasks = dependencies.map(id => workspace.tasks.find(task => task.id === id)).filter(task => task && !path.has(task.id))
  if (!tasks.length) return ''
  return `<ul class="dependency-tree">${tasks.map(task => `<li>
    <span class="badge ${task.status === 'done' ? 'green' : 'orange'}">${task.status === 'done' ? 'Выполнено' : 'Ожидает'}</span>
    ${button(escape(task.name), 'taskDetail', 'text-button', taskValue(workspace, task))}
    ${dependencyTree(workspace, task.dependencies, new Set([...path, task.id]))}</li>`).join('')}</ul>`
}

function taskDetail(workspace, id) {
  const task = workspace.tasks.find(item => item.id === id)
  if (!task) return
  dialogProjectId = workspace.id
  const pending = blockers(workspace, task)
  const status = taskStatuses.find(item => item.id === task.status)
  const sprint = workspace.sprints.find(item => item.id === task.sprintId)
  const canAdvance = task.assigneeId === actorId && ['todo', 'doing'].includes(task.status) && workspace.status !== 'done' && sprint?.status !== 'done'
  const canReview = sprint && task.status === 'review' && canManage(workspace)
  const submitLabel = sprint ? 'Отправить на проверку' : 'Сдать задачу'
  openDialog(task.name, `
    <div class="detail-labels"><span>${taskKey(workspace, task)}</span>${statusLabel(status)}</div>
    ${task.description ? `<p class="description">${escape(task.description)}</p>` : ''}
    <dl class="details"><dt>Исполнитель</dt><dd class="person">${avatar(task.assigneeId)}${escape(user(task.assigneeId).name)}</dd>
      ${task.track ? `<dt>Направление</dt><dd>${escape(task.track)}</dd>` : ''}
      <dt>${periodText(workspace, 'Спринт', 'Этап')}</dt><dd>${escape(sprint ? periodName(workspace, sprint) : periodText(workspace, 'Вне спринта', 'Вне этапа'))}</dd><dt>Дедлайн</dt><dd>${task.due ? formatDate(task.due) : 'Без дедлайна'}</dd></dl>
    ${task.dependencies.length ? `<h3>Зависимости</h3>${dependencyTree(workspace, task.dependencies)}` : ''}
    ${pending.length ? '<p class="blocked-note">Взять задачу в работу можно после завершения всех предшественников.</p>' : ''}
    ${canAdvance ? `<div class="dialog-actions">${pending.length
      ? '<button class="button primary" disabled>Взять в работу</button>'
      : button(task.status === 'todo' ? 'Взять в работу' : submitLabel, 'advanceTask', 'button primary', task.id)}</div>` : ''}
    ${canReview ? `<div class="dialog-actions">
      ${button('Вернуть в работу', 'returnTask', 'button secondary', task.id)}
      ${button('Принять задачу', 'approveTask', 'button primary', task.id)}
    </div>` : ''}
    `)
}

function renderTeam(workspace) {
  const manager = canManage(workspace)
  const available = state.users.filter(person =>
    canUseCategory(state, person, workspace.department) && !workspace.memberIds.includes(person.id),
  ).map(person => person.id)
  const otherMembers = workspace.memberIds.filter(id => id !== workspace.leadId)
  openDialog('Команда', `
    ${manager && available.length ? `<section class="project-team-add" aria-labelledby="add-member-title">
      <h3 id="add-member-title">Добавить участника</h3>
      <form class="inline-form" data-type="addMember">
        <div class="field"><label for="project-member">Участник · ${escape(folderName(workspace.department))}</label>
          <select name="memberId" id="project-member" required>
            <option value="" selected disabled>Выберите участника</option>
            ${memberOptions(available)}
          </select>
        </div>
        <button class="button primary">Добавить в команду</button>
      </form>
    </section>` : ''}
    <ul class="team-list">${workspace.memberIds.map(id => `<li class="person">${avatar(id)}<div><span>${escape(user(id).name)}</span><small>${escape(departmentLabel(user(id)))}</small></div>
      <span class="badge gray">${id === workspace.leadId ? 'Тимлид' : 'Участник'}</span></li>`).join('')}</ul>
    ${manager && !available.length ? '<p class="team-availability">Все доступные участники уже в команде проекта.</p>' : ''}
    ${manager && otherMembers.length ? `<form class="inline-form" data-type="transferLead">
      ${field('Передать роль тимлида', `<select name="memberId">${memberOptions(otherMembers)}</select>`)}
      <button class="button secondary">Передать</button></form>` : ''}
    ${manager ? `<div class="dialog-actions">${button('Завершить проект', 'confirmComplete', 'button secondary')}</div>` : ''}`)
}

function renderSprintTeam(workspace) {
  const sprint = workspace.sprints.find(item => item.id === scope)
  openDialog(periodText(workspace, 'Команда спринта', 'Команда этапа'), `<p class="description">${escape(periodName(workspace, sprint))} · ${dateRange(sprint)}</p>
    <ul class="team-list">${Object.entries(sprint.responsibilities).map(([id, entry]) => `<li class="person">
      ${avatar(id)}<div><strong>${escape(user(id).name)}</strong><small>${escape(entry.role)} · ${escape(entry.area)}</small></div></li>`).join('')}</ul>
    ${Object.keys(sprint.responsibilities).length ? '' : '<p class="description">Роли и зоны ответственности ещё не распределены.</p>'}
    ${canManage(workspace) ? form('setResponsibility',
      field('Участник команды', `<select name="memberId" id="responsibility-member">${memberOptions(workspace.memberIds)}</select>`) +
      field('Роль', '<input name="role" required maxlength="80">') +
      field('Зона ответственности', '<input name="area" required maxlength="200">'), 'Сохранить') : ''}`)
  fillResponsibility()
  dialogUI.remember()
}

function fillResponsibility() {
  const picker = dialog.querySelector('#responsibility-member')
  if (!picker) return
  const sprint = activeWorkspace().sprints.find(item => item.id === scope)
  const entry = sprint.responsibilities[picker.value]
  picker.form.elements.role.value = entry?.role ?? ''
  picker.form.elements.area.value = entry?.area ?? ''
}

function commit(action) {
  try {
    const next = readState()
    const result = applyAction(next, actorId, action)
    localStorage.setItem(storageKey, JSON.stringify(next))
    state = next
    return { result }
  } catch (error) {
    if (dialog.open) dialog.querySelector('.form-error').textContent = error.message
    else notify(error.message)
    return null
  }
}

function notify(message) {
  clearTimeout(noticeTimer)
  notice.textContent = message
  noticeTimer = setTimeout(() => { notice.textContent = '' }, 3000)
}

function taskContext(value) {
  const [workspaceId, taskId] = value.split('|')
  const workspace = visibleProjects().find(item => item.id === workspaceId)
  return { workspace, taskId }
}

function backlogForm(workspace, taskId) {
  const sprints = workspace.sprints.filter(sprint => sprint.status !== 'done')
  if (!sprints.length) return notify(periodText(workspace, 'Сначала создайте спринт в этом проекте.', 'Сначала создайте этап в этом хакатоне.'))
  dialogProjectId = workspace.id
  openDialog(periodText(workspace, 'Добавить задачу в спринт', 'Добавить задачу в этап'), form('assignBacklogTask',
    `<input type="hidden" name="taskId" value="${escape(taskId)}">` +
    field(periodText(workspace, 'Спринт', 'Этап'), `<select name="sprintId">${sprints.map(item => option(item.id, periodName(workspace, item), scope)).join('')}</select>`), 'Добавить'))
}

document.addEventListener('change', event => {
  const { id, value } = event.target
  switch (id) {
    case 'actor':
      actorId = value
      sessionStorage.setItem('dsc-actor', actorId)
      render()
      document.getElementById(id)?.focus()
      break
    case 'workspace-category':
      renderProjectMove(activeWorkspace(), value)
      break
    case 'responsibility-member':
      fillResponsibility()
      break
  }
})

document.addEventListener('click', event => {
  const target = event.target.closest('button[data-action]')
  if (!target) return
  const { action, value } = target.dataset
  const workspace = activeWorkspace()
  switch (action) {
    case 'calendarToday':
    case 'calendarShift': {
      calendarMonth = action === 'calendarToday'
        ? new Date() : new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + Number(value), 1)
      const calendar = target.closest('.club-calendar')
      const next = document.createElement('template')
      next.innerHTML = renderCalendar()
      calendar.querySelector('h2').textContent = next.content.querySelector('h2').textContent
      calendar.querySelector('tbody').replaceWith(next.content.querySelector('tbody'))
      return
    }
    case 'calendarDay': return renderCalendarDay(value)
    case 'openSprint': {
      const [id, sprintId] = value.split('|')
      const project = visibleProjects().find(item => item.id === id)
      if (!project) return
      navSprint = sprintId
      location.hash = projectPath(project)
      return
    }
    case 'pickSprint':
      scope = value
      render()
      return content.querySelector('.sprint-link[aria-pressed="true"]')?.focus()
    case 'startSprint':
    case 'finishSprint':
      if (!commit({ type: 'setSprintStatus', workspaceId: workspace.id, sprintId: value,
        status: action === 'startSprint' ? 'active' : 'done' })) return
      scope = value
      notify(action === 'startSprint' ? periodText(workspace, 'Текущий спринт переключён', 'Этап запущен') : periodText(workspace, 'Спринт завершён', 'Этап завершён'))
      break
    case 'folderForm': return folderForm()
    case 'createWorkspace': return workspaceForm()
    case 'editWorkspace': return workspaceForm(workspace)
    case 'taskForm': return taskForm(workspace)
    case 'sprintForm': return sprintForm(workspace)
    case 'sprintDates': {
      const sprint = workspace.sprints.find(item => item.id === value)
      return openDialog(periodText(workspace, 'Изменить даты спринта', 'Изменить даты этапа'), form('updateSprintDates',
        `<p class="description">${escape(periodName(workspace, sprint))}</p><input type="hidden" name="sprintId" value="${escape(sprint.id)}">` +
        sprintDateFields(sprint.start, sprint.end), 'Сохранить даты'))
    }
    case 'taskDetail': {
      const context = taskContext(value)
      if (context.workspace) return taskDetail(context.workspace, context.taskId)
      break
    }
    case 'assignBacklog': {
      const context = taskContext(value)
      if (context.workspace) return backlogForm(context.workspace, context.taskId)
      break
    }
    case 'team': return renderTeam(workspace)
    case 'sprintTeam':
      scope = value
      return renderSprintTeam(workspace)
    case 'close': return dialogUI.close()
    case 'confirmComplete': return openDialog('Завершить проект?',
      `<p class="description">После завершения доска, задачи и ${periodText(workspace, 'спринты', 'этапы')} будут доступны для просмотра.</p>
      <div class="dialog-actions">${button('Отмена', 'close', 'button secondary')}${button('Завершить', 'completeWorkspace', 'button primary')}</div>`)
    case 'archiveTask':
    case 'restoreTask': {
      const context = taskContext(value)
      if (!context.workspace || !commit({ type: action, workspaceId: context.workspace.id, taskId: context.taskId })) return
      notify(action === 'archiveTask' ? 'Задача в архиве' : 'Задача возвращена')
      break
    }
    case 'advanceTask':
    case 'approveTask':
    case 'returnTask': {
      const id = dialogProjectId ?? workspace?.id
      const change = commit({ type: action, workspaceId: id, taskId: value })
      if (!change) return
      render()
      return taskDetail(state.workspaces.find(item => item.id === id), value)
    }
    case 'completeWorkspace':
      if (!commit({ type: action, workspaceId: workspace.id })) return
      dialogUI.close({ discard: true })
      notify('Проект завершён')
      break
    default: return
  }
  render()
})

dialog.addEventListener('close', () => {
  if (!dialog.open) dialogProjectId = undefined
})

document.addEventListener('submit', event => {
  const type = event.target.dataset.type
  if (!type) return
  event.preventDefault()
  if (dialog.classList.contains('dialog-closing')) return
  const data = new FormData(event.target)
  const change = commit({
    ...Object.fromEntries(data), type, workspaceId: dialogProjectId ?? activeWorkspace()?.id,
    dependencies: data.getAll('dependencies'), memberIds: data.getAll('memberIds'),
    sprintId: type === 'setResponsibility' ? scope : data.get('sprintId'),
  })
  if (!change) return
  dialogUI.remember()
  if (type === 'createFolder') location.hash = categoryPath(change.result.id)
  if (type === 'createWorkspace' || type === 'updateWorkspace') location.hash = projectPath(change.result)
  if (type === 'createSprint') scope = change.result.id
  if (type === 'createTask' && change.result.sprintId) scope = change.result.sprintId
  render()
  if (['addMember', 'transferLead'].includes(type)) renderTeam(activeWorkspace())
  else if (type === 'setResponsibility') renderSprintTeam(activeWorkspace())
  else dialogUI.close({ discard: true })
  notify(type === 'addMember' ? `${user(data.get('memberId')).name} теперь в команде` : 'Изменения сохранены')
})

let lastRouteProject = activeWorkspace()?.id
let lastRouteUrl = location.href
window.addEventListener('hashchange', () => {
  if (!dialogUI.close()) {
    history.replaceState(history.state, '', lastRouteUrl)
    return
  }
  lastRouteUrl = location.href
  const nextProject = activeWorkspace()?.id
  if (nextProject !== lastRouteProject || navSprint) scope = navSprint
  navSprint = undefined
  lastRouteProject = nextProject
  closeDrawer()
  render()
  window.scrollTo(0, 0)
})

window.addEventListener('storage', event => {
  if (event.key !== storageKey) return
  state = readState()
  if (!dialogUI.dirty()) dialogUI.close()
  render()
})

render()
