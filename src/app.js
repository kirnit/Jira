import {
  applyAction, blockers, belongsToDepartment, departments, hackathonStatuses, prepareState, taskStatuses, teamFor, unassignedParticipants,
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
  return prepareState(saved)
}

let state = readState()
const storedActorId = sessionStorage.getItem('dsc-actor')
let actorId = state.users.some(person => person.id === storedActorId && !person.archived) ? storedActorId : 'alina'
let section = 'project'
let department = 'D&M'
let projectId = 'club-analytics'
let hackathonId = ''
let scope = 'all'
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
const lineupEditable = hackathon => hackathon.status === 'open' && !hackathon.lineupLocked

function avatar(id) {
  const person = user(id)
  return `<span class="avatar ${person.tone}" title="${escape(person.name)}" aria-hidden="true">${escape(initials(person.name))}</span>`
}

function activeWorkspace() {
  const id = section === 'project' ? projectId : hackathonId
  return state.workspaces.find(item => item.id === id && item.kind === section)
}

function render() {
  const projects = state.workspaces.filter(item => item.kind === 'project' && item.department === department)
  if (section === 'project' && !projects.some(item => item.id === projectId)) {
    projectId = projects[0]?.id ?? ''
    scope = 'all'
  }
  const workspace = activeWorkspace()
  navigation.innerHTML = [
    ['project', 'Проекты', 'grid-icon'],
    ['hackathon', 'Хакатоны', 'bolt-icon'],
  ].map(([id, label, icon]) => `<button type="button" data-action="section" data-value="${id}" class="nav-button${section === id ? ' active' : ''}" ${section === id ? 'aria-current="page"' : ''}>
    <span class="${icon}" aria-hidden="true"></span>${label}
  </button>`).join('')
  sidebar.innerHTML = section === 'project' ? `
    <label class="sidebar-label" for="department">Департамент</label>
    <select id="department">${departments.map(item => option(item, item, department)).join('')}</select>
    <div class="sidebar-heading"><span class="sidebar-label">Проекты</span>${button('<span aria-hidden="true">+</span><span class="sr-only">Создать проект</span>', 'createWorkspace', 'sidebar-add')}</div>
    <div class="project-list">${projects.map(item => `<button type="button" data-action="project" data-value="${item.id}" class="project-link${item.id === projectId ? ' active' : ''}" ${item.id === projectId ? 'aria-current="true"' : ''}><span aria-hidden="true"></span>${escape(item.name)}</button>`).join('')}</div>
  ` : ''
  profile.innerHTML = `${avatar(actorId)}<div class="profile-picker">
    <div class="profile-caption"><label for="actor">Демо-профиль</label><span id="profile-department">${escape(user(actorId).department)}</span></div>
    <select id="actor" aria-describedby="profile-department">
      ${state.users.filter(person => !person.archived).map(person => option(person.id, person.name, actorId)).join('')}
    </select>
  </div>`
  topbar.innerHTML = `<div class="breadcrumb">${section === 'project'
    ? `<span>Проекты</span><span aria-hidden="true">/</span><span>${escape(department)}</span>${workspace ? `<span aria-hidden="true">/</span><strong>${escape(workspace.name)}</strong>` : ''}`
    : workspace
      ? `${button('Хакатоны', 'section', 'crumb-button', 'hackathon')}<span aria-hidden="true">/</span><strong>${escape(workspace.name)}</strong>`
      : '<strong>Хакатоны</strong>'}</div>
    ${section === 'project' || !workspace ? button('<span aria-hidden="true">+</span> ' + (section === 'project' ? 'Новый проект' : 'Новый хакатон'), 'createWorkspace', 'button secondary') : ''}`

  if (workspace) content.innerHTML = section === 'project' ? renderWorkspace(workspace) : renderHackathon(workspace)
  else if (section === 'hackathon') content.innerHTML = renderHackathons()
  else content.innerHTML = `<div class="page-heading"><div><h1>Проекты · ${escape(department)}</h1><p>В этом департаменте пока нет проектов.</p></div>
    ${button('+ Создать проект', 'createWorkspace', 'button primary')}</div>`
}

function renderWorkspace(workspace) {
  const sprint = workspace.sprints.find(item => item.id === scope)
  const tasks = workspace.tasks.filter(task => scope === 'all' || (task.sprintId ?? 'direct') === scope)
  const done = tasks.filter(task => task.status === 'done').length
  const label = workspace.status === 'done' ? { name: 'Завершён', tone: 'gray' } : { name: 'Активный проект', tone: 'green' }
  const manager = canManage(workspace)
  return `<div class="page-heading">
    <div><span class="badge ${label.tone}"><span class="dot"></span>${label.name}</span>
    <h1>${escape(workspace.name)}</h1>${workspace.description ? `<p>${escape(workspace.description)}</p>` : ''}</div>
    <div class="actions">
      ${button('Команда', 'team', 'button secondary')}
      ${manager ? button('+ Новая задача', 'taskForm', 'button primary') : ''}
    </div>
  </div>
  <section class="board-section" aria-labelledby="board-title">
    <div class="board-toolbar">
      <div class="board-name"><h2 id="board-title">Доска задач</h2><span>${done} / ${tasks.length} выполнено</span></div>
      <div class="actions">
        <label class="sr-only" for="scope">Спринт</label>
        <select id="scope" class="control">
          ${option('all', 'Вся доска', scope)}${option('direct', 'Вне спринтов', scope)}
          ${workspace.sprints.map(item => option(item.id, item.name, scope)).join('')}
        </select>
        ${manager ? button('+ Спринт', 'sprintForm', 'button secondary') : ''}
      </div>
    </div>
    ${sprint ? `<div class="sprint-meta"><span>${dateRange(sprint)}</span>${button('Команда спринта', 'sprintTeam', 'text-button')}</div>` : ''}
    <div class="board">
      ${taskStatuses.map(status => column(status, tasks.filter(task => task.status === status.id),
        task => renderTask(workspace, task), 'Здесь пока нет задач')).join('')}
    </div>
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
  const sprint = workspace.sprints.find(item => item.id === task.sprintId)
  return `<article class="card task-card">
    <div class="card-label"><span class="task-symbol" aria-hidden="true">✓</span>${taskKey(workspace, task)}
      ${pending.length ? '<span class="badge orange task-waiting">Заблокирована</span>' : ''}</div>
    <h4>${button(escape(task.name), 'taskDetail', 'card-title', task.id)}</h4>
    ${task.description ? `<p>${escape(task.description)}</p>` : ''}
    ${sprint ? `<span class="sprint-chip">${escape(sprint.name)}</span>` : ''}
    <div class="card-footer">
      <span class="person">${avatar(task.assigneeId)}${escape(firstName(task.assigneeId))}</span>
      ${task.due ? `<time datetime="${task.due}" title="Дедлайн ${task.due}"><span class="calendar-icon" aria-hidden="true"></span>${formatDate(task.due)}</time>` : ''}
    </div>
  </article>`
}

function participationButton(hackathon) {
  if (!lineupEditable(hackathon)) return ''
  const attending = hackathon.participantIds.includes(actorId)
  return button(attending ? 'Отменить участие' : 'Буду участвовать', 'toggleParticipation',
    'button ' + (attending ? 'secondary' : 'primary'), hackathon.id)
}

function renderHackathons() {
  const hackathons = state.workspaces.filter(item => item.kind === 'hackathon')
  return `<div class="page-heading"><div><h1>Хакатоны</h1><p>Открытые регистрации, текущие и завершённые события клуба.</p></div></div>
    <div class="board hackathon-board">${hackathonStatuses.map(status => column(status,
      hackathons.filter(item => item.status === status.id), renderHackathonCard, 'Здесь пока нет хакатонов')).join('')}</div>`
}

function renderHackathonCard(workspace) {
  return `<article class="card event-card">
    <div class="card-label"><span class="calendar-icon" aria-hidden="true"></span>${dateRange(workspace)}</div>
    <h4>${button(escape(workspace.name), 'hackathon', 'card-title', workspace.id)}</h4>
    ${workspace.description ? `<p>${escape(workspace.description)}</p>` : ''}
    <div class="event-lineup">
      <p>Участники · ${workspace.participantIds.length}</p>
      ${workspace.teams.length ? `<ul class="event-team-preview">${workspace.teams.map(team => `<li>${escape(team.name)} <span>${team.memberIds.length}</span></li>`).join('')}</ul>` : '<p>Команды ещё не созданы</p>'}
      ${workspace.participantIds.includes(actorId) ? '<span class="badge green">Вы участвуете</span>' : ''}
    </div>
    <div class="event-card-actions">${button('Смотреть команды', 'hackathon', 'button secondary', workspace.id)}
      ${participationButton(workspace)}</div>
  </article>`
}

function renderHackathon(hackathon) {
  const label = hackathonStatuses.find(item => item.id === hackathon.status)
  const attending = hackathon.participantIds.includes(actorId)
  const editable = lineupEditable(hackathon)
  const organizer = hackathon.leadId === actorId
  const currentTeam = teamFor(hackathon, actorId)
  const unassigned = unassignedParticipants(hackathon)
  return `<div class="page-heading">
    <div><span class="badge ${label.tone}"><span class="dot"></span>${label.name}</span>
      <h1>${escape(hackathon.name)}</h1>
      ${hackathon.description ? `<p>${escape(hackathon.description)}</p>` : ''}
      <p class="event-date">${dateRange(hackathon)} · ${escape(hackathon.department)}</p>
    </div>
    <div class="actions">${participationButton(hackathon)}</div>
  </div>
  <section class="lineup" aria-labelledby="lineup-title">
    <div class="board-toolbar">
      <div class="board-name"><h2 id="lineup-title">Команды</h2><span>Участники · ${hackathon.participantIds.length}</span></div>
      <div class="actions">
        <span class="badge ${editable ? 'purple' : 'green'}"><span class="dot"></span>${editable ? 'Состав формируется' : 'Состав закреплён'}</span>
        ${editable && (attending || organizer) ? button('+ Создать команду', 'hackathonTeamForm', 'button secondary') : ''}
      </div>
    </div>
    ${hackathon.status === 'open' ? '<p class="lineup-note">Здесь клуб собирает команды. Регистрация на событие проходит у его организаторов.</p>' : ''}
    ${attending ? `<p class="lineup-note"><span>${currentTeam ? `Ваша команда · ${escape(currentTeam.name)}` : 'Вы участвуете. Выберите команду.'}</span>
      ${editable && currentTeam ? button('Выйти из команды', 'leaveHackathonTeam', 'text-button') : ''}</p>` : ''}
    ${hackathon.teams.length ? `<div class="team-grid">${hackathon.teams.map(team => `<article class="card lineup-card">
      <h3>${escape(team.name)}${team === currentTeam ? '<span class="badge purple">Ваша команда</span>' : ''}</h3>
      ${team.memberIds.length ? participantList(team.memberIds) : '<p>Пока нет участников</p>'}
      ${editable && attending && team !== currentTeam
        ? button(currentTeam ? 'Перейти в команду' : 'Вступить в команду', 'joinHackathonTeam', 'button secondary', team.id) : ''}
    </article>`).join('')}</div>` : '<p class="empty">Команды ещё не созданы</p>'}
    ${unassigned.length ? `<div class="card unassigned"><h3>Без команды · ${unassigned.length}</h3>${participantList(unassigned)}</div>` : ''}
    ${organizer && hackathon.status !== 'done' ? renderLineupControls(hackathon, unassigned.length) : ''}
  </section>`
}

function participantList(ids) {
  return `<ul class="team-list">${ids.map(id => `<li class="person">${avatar(id)}<span>${escape(user(id).name)}</span></li>`).join('')}</ul>`
}

function renderLineupControls(hackathon, unassignedCount) {
  const editable = lineupEditable(hackathon)
  const canLock = !unassignedCount && hackathon.teams.some(team => team.memberIds.length)
  return `<div class="card lineup-controls">
    <h3>Управление составом</h3>
    ${editable && hackathon.participantIds.length && hackathon.teams.length ? `<form class="lineup-assignment" data-type="assignHackathonTeam">
      ${field('Участник', `<select name="memberId">${memberOptions(hackathon.participantIds)}</select>`)}
      ${field('Команда', `<select name="teamId">${hackathon.teams.map(team => option(team.id, team.name)).join('')}</select>`)}
      <button class="button secondary">Назначить</button>
    </form>` : ''}
    ${editable && !canLock ? `<p>${unassignedCount ? 'Распределите участников без команды, чтобы закрепить состав.' : 'Добавьте участников хотя бы в одну команду, чтобы закрепить состав.'}</p>` : ''}
    <div class="actions">
      ${hackathon.status === 'running'
        ? button('Завершить хакатон', 'confirmComplete', 'button secondary')
        : `${editable ? (canLock ? button('Закрепить состав', 'lockLineup', 'button secondary') : '')
          : button('Открыть состав для изменений', 'unlockLineup', 'button secondary')}
        ${canLock ? button('Запустить хакатон', 'confirmStart', 'button primary') : ''}`}
    </div>
  </div>`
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

const nameField = () => field('Название', '<input name="name" required maxlength="100" autofocus>')
const descriptionField = () => field('Описание · необязательно', '<textarea name="description" rows="3" maxlength="1000"></textarea>')
const datesFields = () => `<div class="field-row">
  ${field('Дата начала', '<input name="start" type="date" required>')}
  ${field('Дата окончания', '<input name="end" type="date" required>')}
</div>`
const departmentLabel = person => departments.filter(item => belongsToDepartment(person, item)).join(' + ')
const memberOptions = ids => ids.map(id => option(id, `${user(id).name} · ${departmentLabel(user(id))}`, actorId)).join('')

function workspaceForm() {
  const person = user(actorId)
  const choices = section === 'project' ? departments.filter(item => belongsToDepartment(person, item)) : departments
  const defaultDepartment = section === 'project' && choices.includes(department) ? department : person.department
  openDialog(section === 'project' ? 'Новый проект' : 'Новый хакатон', form('createWorkspace',
    nameField() + descriptionField() +
    field('Департамент', `<select name="department">${choices.map(item => option(item, item, defaultDepartment)).join('')}</select>`) +
    (section === 'hackathon' ? datesFields() : '')))
}

function taskForm(workspace) {
  openDialog('Новая задача', form('createTask', nameField() + descriptionField() +
    field('Исполнитель', `<select name="assigneeId">${memberOptions(workspace.memberIds)}</select>`) +
    field('Спринт', `<select name="sprintId">${option('', 'Вне спринта', scope === 'all' || scope === 'direct' ? '' : scope)}
      ${workspace.sprints.map(item => option(item.id, item.name, scope)).join('')}</select>`) +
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
  const canAdvance = task.assigneeId === actorId && task.status !== 'done' && workspace.status !== 'done'
  openDialog(task.name, `
    <div class="detail-labels"><span>${taskKey(workspace, task)}</span><span class="badge ${status.tone}"><span class="dot"></span>${status.name}</span></div>
    ${task.description ? `<p class="description">${escape(task.description)}</p>` : ''}
    <dl class="details"><dt>Исполнитель</dt><dd class="person">${avatar(task.assigneeId)}${escape(user(task.assigneeId).name)}</dd>
      <dt>Спринт</dt><dd>${escape(sprint?.name ?? 'Вне спринта')}</dd><dt>Дедлайн</dt><dd>${task.due ? formatDate(task.due) : 'Без дедлайна'}</dd></dl>
    ${task.dependencies.length ? `<h3>Зависимости</h3>${dependencyTree(workspace, task.dependencies)}` : ''}
    ${pending.length ? '<p class="blocked-note">Взять задачу в работу можно после завершения всех предшественников.</p>' : ''}
    ${canAdvance ? `<div class="dialog-actions">${pending.length
      ? '<button class="button primary" disabled>Взять в работу</button>'
      : button(task.status === 'todo' ? 'Взять в работу' : 'Сдать задачу', 'advanceTask', 'button primary', task.id)}</div>` : ''}`)
}

function renderTeam(workspace) {
  const manager = canManage(workspace)
  const available = state.users.filter(person =>
    !person.archived && belongsToDepartment(person, workspace.department) && !workspace.memberIds.includes(person.id),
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
      </form>` : '<p class="description">Все участники департамента уже в команде проекта.</p>'}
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
      scope = 'all'
      break
    case 'scope':
      scope = value
      break
    case 'actor':
      actorId = value
      sessionStorage.setItem('dsc-actor', actorId)
      break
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
    case 'section':
      if (section !== value) scope = 'all'
      section = value
      if (section === 'hackathon') {
        hackathonId = ''
        scope = 'all'
      }
      break
    case 'project':
      projectId = value
      scope = 'all'
      break
    case 'hackathon':
      hackathonId = value
      scope = 'all'
      break
    case 'createWorkspace': return workspaceForm()
    case 'hackathonTeamForm': {
      const joining = workspace.participantIds.includes(actorId)
      return openDialog('Новая команда', form('createHackathonTeam', nameField(), joining ? 'Создать и вступить' : 'Создать команду'))
    }
    case 'taskForm': return taskForm(workspace)
    case 'sprintForm': return openDialog('Новый спринт', form('createSprint', nameField() + datesFields()))
    case 'taskDetail': return taskDetail(workspace, value)
    case 'team': return renderTeam(workspace)
    case 'sprintTeam': return renderSprintTeam(workspace)
    case 'close': return dialog.close()
    case 'confirmStart': return openDialog('Запустить хакатон?',
      `<p class="description">Хакатон перейдёт в «Идут сейчас», составы команд будут закреплены до его окончания.</p>
      <div class="dialog-actions">${button('Отмена', 'close', 'button secondary')}${button('Запустить', 'startHackathon', 'button primary')}</div>`)
    case 'confirmComplete': return openDialog(section === 'hackathon' ? 'Завершить хакатон?' : 'Завершить проект?',
      `<p class="description">${section === 'hackathon' ? 'Хакатон перейдёт в «Завершились». Составы команд будут доступны для просмотра.'
        : 'После завершения доска, задачи и спринты будут доступны для просмотра.'}</p>
      <div class="dialog-actions">${button('Отмена', 'close', 'button secondary')}${button('Завершить', 'completeWorkspace', 'button primary')}</div>`)
    case 'advanceTask': {
      const change = commit({ type: action, workspaceId: workspace.id, taskId: value })
      if (!change) return
      render()
      return taskDetail(activeWorkspace(), value)
    }
    case 'toggleParticipation': {
      const change = commit({ type: action, workspaceId: value })
      if (!change) return
      notify(change.result ? 'Вы в списке участников' : 'Участие отменено')
      break
    }
    case 'joinHackathonTeam':
    case 'leaveHackathonTeam':
    case 'lockLineup':
    case 'unlockLineup':
      if (!commit({ type: action, workspaceId: workspace.id, teamId: value })) return
      notify({
        joinHackathonTeam: 'Команда обновлена',
        leaveHackathonTeam: 'Вы вышли из команды',
        lockLineup: 'Состав команд закреплён',
        unlockLineup: 'Состав снова можно менять',
      }[action])
      break
    case 'startHackathon':
    case 'completeWorkspace':
      if (!commit({ type: action, workspaceId: workspace.id })) return
      dialog.close()
      notify(action === 'startHackathon' ? 'Хакатон начался' : 'Рабочая область завершена')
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
    ...Object.fromEntries(data), type, kind: section, workspaceId: activeWorkspace()?.id,
    dependencies: data.getAll('dependencies'),
    sprintId: type === 'setResponsibility' ? scope : data.get('sprintId'),
  })
  if (!change) return
  if (type === 'createWorkspace') {
    const workspace = change.result
    if (section === 'project') {
      department = workspace.department
      projectId = workspace.id
    } else hackathonId = workspace.id
    scope = 'all'
  }
  if (type === 'createSprint') scope = change.result.id
  if (type === 'createTask' && scope !== 'all') scope = change.result.sprintId ?? 'direct'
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
