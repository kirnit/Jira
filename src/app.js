import {
  applyAction, blockers, belongsToDepartment, canJoinProject, departments, hackathonsCategory,
  nextSprintStart, prepareState, projectCategories, sprintStatusConflict, sprintStatuses, taskStatuses,
} from './board.js'
import { demoState, retiredDemoUserId } from './demo.js'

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
const storedCategory = sessionStorage.getItem('dsc-project-category')
let department = projectCategories.includes(storedCategory) ? storedCategory : 'D&M'
let projectId = sessionStorage.getItem('dsc-project-id') ?? 'club-analytics'
let scope
let noticeTimer

const navigation = document.querySelector('#navigation')
const sidebar = document.querySelector('#sidebar-content')
const profile = document.querySelector('#profile')
const topbar = document.querySelector('#topbar')
const content = document.querySelector('#content')
const dialog = document.querySelector('#dialog')
const notice = document.querySelector('#notice')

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

function activeWorkspace() {
  return state.workspaces.find(item => item.id === projectId && item.kind === 'project')
}

function render() {
  const projects = state.workspaces.filter(item => item.kind === 'project' && item.department === department)
  if (!projects.some(item => item.id === projectId)) {
    projectId = projects[0]?.id ?? ''
    scope = undefined
  }
  sessionStorage.setItem('dsc-project-category', department)
  sessionStorage.setItem('dsc-project-id', projectId)
  const workspace = activeWorkspace()
  navigation.innerHTML = '<div class="nav-button active"><span class="grid-icon" aria-hidden="true"></span>Проекты</div>'
  sidebar.innerHTML = `
    <label class="sidebar-label" for="department">Категория проектов</label>
    <select id="department">${projectCategories.map(item => option(item, item, department)).join('')}</select>
    <div class="sidebar-heading"><span class="sidebar-label">Проекты</span>${button('<span aria-hidden="true">+</span><span class="sr-only">Создать проект</span>', 'createWorkspace', 'sidebar-add')}</div>
    <div class="project-list">${projects.map(item => `<button type="button" data-action="project" data-value="${item.id}" class="project-link${item.id === projectId ? ' active' : ''}" ${item.id === projectId ? 'aria-current="true"' : ''}><span aria-hidden="true"></span>${escape(item.name)}</button>`).join('')}</div>
  `
  profile.innerHTML = `${avatar(actorId)}<div class="profile-picker">
    <div class="profile-caption"><label for="actor">Демо-профиль</label><span id="profile-department">${escape(user(actorId).department)}</span></div>
    <select id="actor" aria-describedby="profile-department">
      <button type="button"><selectedcontent></selectedcontent></button>
      ${state.users.filter(person => !person.archived).map(person =>
        `<option value="${escape(person.id)}"${selected(person.id, actorId)}><span>${escape(person.name)}</span><small> · ${escape(person.department)}</small></option>`,
      ).join('')}
    </select>
  </div>`
  topbar.innerHTML = `<div class="breadcrumb"><span>Проекты</span><span aria-hidden="true">/</span><span>${escape(department)}</span>
    ${workspace ? `<span aria-hidden="true">/</span><strong>${escape(workspace.name)}</strong>` : ''}</div>
    ${button('<span aria-hidden="true">+</span> Новый проект', 'createWorkspace', 'button secondary')}`

  if (workspace) content.innerHTML = renderWorkspace(workspace)
  else content.innerHTML = `<div class="page-heading"><div><h1>${escape(department)}</h1><p>В этой категории пока нет проектов.</p></div>
    ${button('+ Создать проект', 'createWorkspace', 'button primary')}</div>`
}

function renderWorkspace(workspace) {
  const sprints = [...workspace.sprints].sort((a, b) => a.start.localeCompare(b.start))
  const currentId = sprints.find(item => ['active', 'review'].includes(item.status))?.id
  const scheduled = sprints.filter(item => item.status !== 'done')
  const archived = sprints.filter(item => item.status === 'done').reverse()
  scope ??= currentId ?? scheduled[0]?.id ?? 'direct'
  const sprint = sprints.find(item => item.id === scope)
  const viewingArchive = sprint?.status === 'done'
  const activeStatus = sprint ? sprintStatuses[sprint.status] : null
  const columns = sprint ? taskStatuses : taskStatuses.filter(status => status.id !== 'review')
  const tasks = workspace.tasks.filter(task => (task.sprintId ?? 'direct') === scope)
  const done = tasks.filter(task => task.status === 'done').length
  const label = workspace.status === 'done' ? { name: 'Завершён', tone: 'gray' } : { name: 'Активный проект', tone: 'green' }
  const manager = canManage(workspace)
  const canEditSprint = workspace.status !== 'done' && workspace.memberIds.includes(actorId)
  let statusHint = ''
  if (canEditSprint && sprint?.status === 'planned') statusHint = sprintStatusConflict(workspace, sprint, 'active', manager)
  if (canEditSprint && sprint?.status === 'active') statusHint = sprintStatusConflict(workspace, sprint, 'review', manager)
  if (manager && sprint?.status === 'review') statusHint = sprintStatusConflict(workspace, sprint, 'done', manager)
  return `<div class="page-heading">
    <div><span class="badge ${label.tone}"><span class="dot"></span>${label.name}</span>
    ${workspace.department === hackathonsCategory ? '<span class="badge purple">Хакатон</span>' : ''}
    <h1>${escape(workspace.name)}</h1>${workspace.description ? `<p>${escape(workspace.description)}</p>` : ''}</div>
    <div class="actions">
      ${workspace.leadId === actorId ? button('Редактировать проект', 'editWorkspace', 'button secondary') : ''}
      ${button('Команда', 'team', 'button secondary')}
      ${manager ? button('+ Новая задача', 'taskForm', 'button primary') : ''}
    </div>
  </div>
  <section class="board-section" aria-labelledby="board-title">
    <div class="board-toolbar">
      <div class="board-name"><h2 id="board-title">Доска задач</h2><span>${done} / ${tasks.length} выполнено</span></div>
      <div class="actions board-controls">
        <label class="sr-only" for="scope">Выбрать спринт</label>
        <div class="sprint-menu">
          <select id="scope" class="control ${activeStatus?.tone ?? ''}">
          ${option('direct', 'Вне спринтов', scope)}
          ${scheduled.map(item => option(item.id, `${item.name} · ${sprintStatuses[item.status].name}`, scope)).join('')}
          ${viewingArchive ? option(sprint.id, `${sprint.name} · Архив`, scope) : ''}
          </select>
        </div>
        ${manager ? button('+ Спринт', 'sprintForm', 'button secondary') : ''}
      </div>
    </div>
    ${sprint ? `<div class="sprint-meta"><span>${dateRange(sprint)}</span>${button('Команда спринта', 'sprintTeam', 'text-button')}
      ${canEditSprint ? button('Изменить даты', 'sprintDates', 'text-button') : ''}
      ${canEditSprint ? `<label class="sprint-status-field">Статус спринта
        <select id="sprint-status" class="control"${statusHint ? ' aria-describedby="sprint-status-hint"' : ''}>
          ${Object.entries(sprintStatuses).map(([id, status]) => `<option value="${id}"${selected(id, sprint.status)}
            ${sprintStatusConflict(workspace, sprint, id, manager) ? 'disabled' : ''}>${status.name}</option>`).join('')}
        </select>
      </label>` : ''}
    </div>` : ''}
    ${statusHint ? `<p class="sprint-meta" id="sprint-status-hint">${statusHint}</p>` : ''}
    ${sprint?.goals ? `<div class="sprint-goals"><h3>Цели спринта</h3><p>${escape(sprint.goals)}</p></div>` : ''}
    <div class="board${sprint ? ' sprint-board' : ''}">
      ${columns.map(status => column(status, tasks.filter(task => task.status === status.id),
        task => renderTask(workspace, task), 'Здесь пока нет задач')).join('')}
    </div>
    ${archived.length ? `<details class="sprint-archive"${viewingArchive ? ' open' : ''}>
      <summary>Архив спринтов <span>${archived.length}</span></summary>
      <ul>${archived.map(item => `<li>
        <button type="button" class="button secondary" data-action="archivedSprint" data-value="${escape(item.id)}"
          aria-pressed="${item.id === scope}">${escape(item.name)}</button>
        <span>${dateRange(item)}</span>
      </li>`).join('')}</ul>
    </details>` : ''}
  </section>`
}

function column(status, items, renderCard, empty) {
  return `<section class="column ${status.tone}">
    <h3><span class="dot"></span>${status.name}<span class="count">${items.length}</span></h3>
    <div class="cards">${items.length ? items.map(renderCard).join('') : `<p class="empty">${empty}</p>`}</div>
  </section>`
}

function renderTask(workspace, task) {
  const pending = blockers(workspace, task)
  return `<article class="card task-card">
    <div class="card-label"><span class="task-symbol" aria-hidden="true">✓</span>${taskKey(workspace, task)}
      ${pending.length ? '<span class="badge orange task-waiting">Заблокирована</span>' : ''}</div>
    <h4>${button(escape(task.name), 'taskDetail', 'card-title', task.id)}</h4>
    ${task.description ? `<p>${escape(task.description)}</p>` : ''}
    ${task.track ? `<span class="sprint-chip">${escape(task.track)}</span>` : ''}
    <div class="card-footer">
      <span class="person">${avatar(task.assigneeId)}${escape(firstName(task.assigneeId))}</span>
      ${task.due ? `<time datetime="${task.due}" title="Дедлайн ${task.due}"><span class="calendar-icon" aria-hidden="true"></span>${formatDate(task.due)}</time>` : ''}
    </div>
  </article>`
}

function openDialog(title, body) {
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${escape(title)}</h2>
    ${button('<span aria-hidden="true">×</span><span class="sr-only">Закрыть</span>', 'close', 'close-button')}</div>
    ${body}<p class="form-error" role="alert"></p>`
  if (!dialog.open) dialog.showModal()
  else dialog.querySelector('.close-button').focus()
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

function workspaceForm(workspace) {
  const choices = workspace ? projectCategories : projectCategories.filter(item => canJoinProject(user(actorId), item))
  const initialCategory = workspace?.department ?? (choices.includes(department) ? department : user(actorId).department)
  openDialog(workspace ? 'Редактировать проект' : 'Новый проект', form(
    workspace ? 'updateWorkspace' : 'createWorkspace',
    nameField(workspace?.name) + descriptionField(workspace?.description) +
    field('Категория проекта', `<select name="department" id="workspace-category">${choices.map(item => option(item, item, initialCategory)).join('')}</select>`) +
    (workspace ? '<div id="move-project"></div>' : ''),
    workspace ? 'Сохранить проект' : 'Создать',
  ))
}

function renderProjectMove(workspace, category) {
  const container = dialog.querySelector('#move-project')
  if (!container) return
  container.innerHTML = ''
  if (workspace.department === category) return
  const eligible = state.users.filter(person => canJoinProject(person, category))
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
    Их задачи перейдут тимлиду проекта. Их роли в спринтах будут сняты.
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
  const earliest = nextSprintStart(workspace.sprints)
  const min = earliest.length === 10 ? earliest : ''
  openDialog('Новый спринт', form('createSprint', nameField() + sprintDateFields('', '', min) +
    `${min ? `<p class="sprint-meta">Ближайшая дата начала — ${formatDate(min)}.</p>` : ''}
    ${field('Цели спринта по направлениям · необязательно', '<textarea name="goals" rows="3" maxlength="1600"></textarea>')}`))
}

function taskForm(workspace) {
  const availableSprints = workspace.sprints.filter(sprint => ['planned', 'active'].includes(sprint.status))
  const selectedSprintId = availableSprints.some(sprint => sprint.id === scope) ? scope : ''
  openDialog('Новая задача', form('createTask', nameField() + descriptionField() +
    field('Направление проекта · необязательно', '<input name="track" maxlength="80">') +
    field('Исполнитель', `<select name="assigneeId">${memberOptions(workspace.memberIds)}</select>`) +
    field('Спринт', `<select name="sprintId">${option('', 'Вне спринта', selectedSprintId)}
      ${availableSprints.map(item => option(item.id, item.name, selectedSprintId)).join('')}</select>`) +
    field('Дедлайн · необязательно', '<input name="due" type="date">') +
    (workspace.tasks.length ? `<fieldset class="dependencies"><legend>Задачи-предшественники · необязательно</legend>
      ${workspace.tasks.map(task => `<label><input type="checkbox" name="dependencies" value="${task.id}">${taskKey(workspace, task)} · ${escape(task.name)}</label>`).join('')}</fieldset>` : '')))
}

function dependencyTree(workspace, dependencies, path = new Set()) {
  const tasks = dependencies.map(id => workspace.tasks.find(task => task.id === id)).filter(task => task && !path.has(task.id))
  if (!tasks.length) return ''
  return `<ul class="dependency-tree">${tasks.map(task => `<li>
    <span class="badge ${task.status === 'done' ? 'green' : 'orange'}">${task.status === 'done' ? 'Выполнено' : 'Ожидает'}</span>
    ${button(escape(task.name), 'taskDetail', 'text-button', task.id)}
    ${dependencyTree(workspace, task.dependencies, new Set([...path, task.id]))}</li>`).join('')}</ul>`
}

function taskDetail(workspace, id) {
  const task = workspace.tasks.find(item => item.id === id)
  const pending = blockers(workspace, task)
  const status = taskStatuses.find(item => item.id === task.status)
  const sprint = workspace.sprints.find(item => item.id === task.sprintId)
  const canAdvance = task.assigneeId === actorId && ['todo', 'doing'].includes(task.status) && workspace.status !== 'done'
  const canReview = sprint && task.status === 'review' && canManage(workspace)
  const canResubmit = sprint?.status === 'active' && task.status === 'done' && canManage(workspace)
  const submitLabel = sprint ? 'Отправить на проверку' : 'Сдать задачу'
  openDialog(task.name, `
    <div class="detail-labels"><span>${taskKey(workspace, task)}</span><span class="badge ${status.tone}"><span class="dot"></span>${status.name}</span></div>
    ${task.description ? `<p class="description">${escape(task.description)}</p>` : ''}
    <dl class="details"><dt>Исполнитель</dt><dd class="person">${avatar(task.assigneeId)}${escape(user(task.assigneeId).name)}</dd>
      ${task.track ? `<dt>Направление</dt><dd>${escape(task.track)}</dd>` : ''}
      <dt>Спринт</dt><dd>${escape(sprint?.name ?? 'Вне спринта')}</dd><dt>Дедлайн</dt><dd>${task.due ? formatDate(task.due) : 'Без дедлайна'}</dd></dl>
    ${task.dependencies.length ? `<h3>Зависимости</h3>${dependencyTree(workspace, task.dependencies)}` : ''}
    ${pending.length ? '<p class="blocked-note">Взять задачу в работу можно после завершения всех предшественников.</p>' : ''}
    ${canAdvance ? `<div class="dialog-actions">${pending.length
      ? '<button class="button primary" disabled>Взять в работу</button>'
      : button(task.status === 'todo' ? 'Взять в работу' : submitLabel, 'advanceTask', 'button primary', task.id)}</div>` : ''}
    ${canReview ? `<div class="dialog-actions">
      ${button('Вернуть в работу', 'returnTask', 'button secondary', task.id)}
      ${sprint.status !== 'review' ? button('Принять задачу', 'approveTask', 'button primary', task.id) : ''}
    </div>` : ''}
    ${canResubmit ? `<div class="dialog-actions">${button('Вернуть на проверку', 'resubmitTask', 'button secondary', task.id)}</div>` : ''}`)
}

function renderTeam(workspace) {
  const manager = canManage(workspace)
  const available = state.users.filter(person =>
    canJoinProject(person, workspace.department) && !workspace.memberIds.includes(person.id),
  ).map(person => person.id)
  const otherMembers = workspace.memberIds.filter(id => id !== workspace.leadId)
  openDialog('Команда', `
    ${manager ? `<section class="project-team-add" aria-labelledby="add-member-title">
      <h3 id="add-member-title">Добавить участника</h3>
      ${available.length ? `<form class="inline-form" data-type="addMember">
        <div class="field"><label for="project-member">Участник · ${escape(workspace.department)}</label>
          <select name="memberId" id="project-member" required>
            <option value="" selected disabled>Выберите участника</option>
            ${memberOptions(available)}
          </select>
        </div>
        <button class="button primary">Добавить в команду</button>
      </form>` : '<p class="description">Все доступные участники уже в команде проекта.</p>'}
    </section>` : ''}
    <ul class="team-list">${workspace.memberIds.map(id => `<li class="person">${avatar(id)}<div><span>${escape(user(id).name)}</span><small>${escape(departmentLabel(user(id)))}</small></div>
      <span class="badge gray">${id === workspace.leadId ? 'Тимлид' : 'Участник'}</span></li>`).join('')}</ul>
    ${manager && otherMembers.length ? `<form class="inline-form" data-type="transferLead">
      ${field('Передать роль тимлида', `<select name="memberId">${memberOptions(otherMembers)}</select>`)}
      <button class="button secondary">Передать</button></form>` : ''}
    ${manager ? `<div class="dialog-actions">${button('Завершить проект', 'confirmComplete', 'button secondary')}</div>` : ''}`)
}

function renderSprintTeam(workspace) {
  const sprint = workspace.sprints.find(item => item.id === scope)
  openDialog('Команда спринта', `<p class="description">${escape(sprint.name)} · ${dateRange(sprint)}</p>
    <ul class="team-list">${Object.entries(sprint.responsibilities).map(([id, entry]) => `<li class="person">
      ${avatar(id)}<div><strong>${escape(user(id).name)}</strong><small>${escape(entry.role)} · ${escape(entry.area)}</small></div></li>`).join('')}</ul>
    ${Object.keys(sprint.responsibilities).length ? '' : '<p class="description">Роли и зоны ответственности ещё не распределены.</p>'}
    ${canManage(workspace) ? form('setResponsibility',
      field('Участник команды', `<select name="memberId" id="responsibility-member">${memberOptions(workspace.memberIds)}</select>`) +
      field('Роль', '<input name="role" required maxlength="80">') +
      field('Зона ответственности', '<input name="area" required maxlength="200">'), 'Сохранить') : ''}`)
  fillResponsibility()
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

document.addEventListener('change', event => {
  const { id, value } = event.target
  switch (id) {
    case 'department':
      department = value
      projectId = ''
      scope = undefined
      break
    case 'scope':
      scope = value
      break
    case 'sprint-status': {
      const workspace = activeWorkspace()
      if (commit({ type: 'setSprintStatus', workspaceId: workspace.id, sprintId: scope, status: value })) {
        notify('Статус спринта сохранён')
      }
      break
    }
    case 'actor':
      actorId = value
      sessionStorage.setItem('dsc-actor', actorId)
      break
    case 'workspace-category':
      renderProjectMove(activeWorkspace(), value)
      return
    case 'responsibility-member':
      fillResponsibility()
      return
    default:
      return
  }
  render()
  document.getElementById(id)?.focus()
})

document.addEventListener('click', event => {
  const target = event.target.closest('button[data-action]')
  if (!target) return
  const { action, value } = target.dataset
  const workspace = activeWorkspace()
  switch (action) {
    case 'project':
      projectId = value
      scope = undefined
      break
    case 'archivedSprint':
      scope = value
      render()
      return content.querySelector('.sprint-archive [aria-pressed="true"]')?.focus()
    case 'createWorkspace': return workspaceForm()
    case 'editWorkspace': return workspaceForm(workspace)
    case 'taskForm': return taskForm(workspace)
    case 'sprintForm': return sprintForm(workspace)
    case 'sprintDates': {
      const sprint = workspace.sprints.find(item => item.id === scope)
      return openDialog('Изменить даты спринта', form('updateSprintDates',
        `<p class="description">${escape(sprint.name)}</p><input type="hidden" name="sprintId" value="${escape(sprint.id)}">` +
        sprintDateFields(sprint.start, sprint.end), 'Сохранить даты'))
    }
    case 'taskDetail': return taskDetail(workspace, value)
    case 'team': return renderTeam(workspace)
    case 'sprintTeam': return renderSprintTeam(workspace)
    case 'close': return dialog.close()
    case 'confirmComplete': return openDialog('Завершить проект?',
      `<p class="description">После завершения доска, задачи и спринты будут доступны для просмотра.</p>
      <div class="dialog-actions">${button('Отмена', 'close', 'button secondary')}${button('Завершить', 'completeWorkspace', 'button primary')}</div>`)
    case 'advanceTask':
    case 'approveTask':
    case 'returnTask':
    case 'resubmitTask': {
      const change = commit({ type: action, workspaceId: workspace.id, taskId: value })
      if (!change) return
      render()
      return taskDetail(activeWorkspace(), value)
    }
    case 'completeWorkspace':
      if (!commit({ type: action, workspaceId: workspace.id })) return
      dialog.close()
      notify('Проект завершён')
      break
    default: return
  }
  render()
})

document.addEventListener('submit', event => {
  const type = event.target.dataset.type
  if (!type) return
  event.preventDefault()
  const data = new FormData(event.target)
  const change = commit({
    ...Object.fromEntries(data), type, workspaceId: activeWorkspace()?.id,
    dependencies: data.getAll('dependencies'),
    sprintId: type === 'setResponsibility' ? scope : data.get('sprintId'),
  })
  if (!change) return
  if (type === 'createWorkspace' || type === 'updateWorkspace') {
    department = change.result.department
    projectId = change.result.id
    if (type === 'createWorkspace') scope = undefined
  }
  if (type === 'createSprint') scope = change.result.id
  if (type === 'createTask') scope = change.result.sprintId ?? 'direct'
  render()
  if (['addMember', 'transferLead'].includes(type)) renderTeam(activeWorkspace())
  else if (type === 'setResponsibility') renderSprintTeam(activeWorkspace())
  else if (dialog.open) dialog.close()
  notify(type === 'addMember' ? `${user(data.get('memberId')).name} теперь в команде` : 'Изменения сохранены')
})

window.addEventListener('storage', event => {
  if (event.key !== storageKey) return
  state = readState()
  if (dialog.open) dialog.close()
  render()
})

render()
