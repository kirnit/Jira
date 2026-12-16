import { applyAction, blockers, departments, taskStatuses } from './board.js'
import { demoState } from './demo.js'

export const flowStatuses = taskStatuses.map(status => status.id === 'review'
  ? { ...status, name: 'На проверке' }
  : status)

const statusNames = Object.fromEntries(flowStatuses.map(status => [status.id, status.name]))
const isCurrent = sprint => ['active', 'review'].includes(sprint.status)
export const currentSprint = project => project.sprints.find(isCurrent)
export const nextSprint = project => project.sprints.filter(sprint => sprint.status === 'planned')
  .sort((a, b) => a.start.localeCompare(b.start))[0]
export const canEditProject = (actor, project) =>
  actor.id === project.leadId && project.status !== 'done' && !project.archivedAt
export const canManageClubTask = (actor, task) => actor.role === 'club-head' ||
  (actor.role === 'department-head' && actor.department === task.department)

const recentDuration = 7 * 86_400_000
const taskActions = new Set(['moveTask', 'scheduleTask', 'createClubTask', 'archiveClubTask', 'createTask'])

export function recentTasksFor(state, actorId, now = new Date()) {
  const cutoff = now.getTime() - recentDuration
  return (state.recent ?? []).filter(entry => entry.actorId === actorId && Date.parse(entry.at) >= cutoff)
}

export function rememberRecentTask(state, actorId, { workspaceId, taskId }, now = new Date()) {
  const cutoff = now.getTime() - recentDuration
  const otherProfiles = (state.recent ?? []).filter(entry => entry.actorId && entry.actorId !== actorId &&
    Date.parse(entry.at) >= cutoff)
  const own = recentTasksFor(state, actorId, now).filter(entry => entry.taskId !== taskId ||
    entry.workspaceId !== workspaceId)
  state.recent = [{ actorId, workspaceId, taskId, at: now.toISOString() }, ...own.slice(0, 6), ...otherProfiles]
}

function requireRule(condition, message) {
  if (!condition) throw new Error(message)
}

export function dayKey(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

export function taskMoveError(actor, task, project, status) {
  if (!Object.hasOwn(statusNames, status)) return 'Выберите статус задачи.'
  if (task.archivedAt || project?.archivedAt || project?.status === 'done' ||
      project?.sprints.some(sprint => sprint.id === task.sprintId && sprint.status === 'done')) {
    return 'Задача доступна для просмотра.'
  }
  if (task.inBacklog || (project && !task.sprintId)) return 'Сначала добавьте задачу на доску.'
  const manager = project ? canEditProject(actor, project) : canManageClubTask(actor, task)
  if (!manager && (task.status === 'done' || status === 'done')) {
    return project ? 'Завершить или вернуть выполненную задачу может только лид проекта.'
      : 'Завершить или вернуть выполненное поручение может только хэд.'
  }
  if (!manager && task.assigneeId !== actor.id) return 'Статус может менять исполнитель задачи.'
  if (project && status !== 'todo' && status !== task.status && blockers(project, task).length) {
    return 'Сначала выполните задачи-предшественники.'
  }
  return ''
}

export function applyFlowAction(state, actorId, action, now = new Date()) {
  const actor = state.users.find(person => person.id === actorId && !person.archived)
  requireRule(actor, 'Выберите демо-профиль.')
  const { type, workspaceId, taskId, sprintId, status } = action
  const project = state.workspaces.find(item => item.id === workspaceId)
  requireRule(!workspaceId || project, 'Проект не найден.')
  const tasks = project ? project.tasks : state.clubTasks
  const task = tasks.find(item => item.id === taskId)
  const sprint = project?.sprints.find(item => item.id === sprintId)
  const at = now.toISOString()
  let result
  let description

  if (project?.archivedAt) throw new Error('Проект в архиве.')

  switch (type) {
    case 'moveTask': {
      requireRule(task, 'Задача не найдена.')
      const error = taskMoveError(actor, task, project, status)
      requireRule(!error, error)
      if (task.status === status) return task
      task.status = status
      task.updatedAt = at
      result = task
      description = `«${task.name}» → ${statusNames[status]}`
      break
    }
    case 'createClubTask': {
      const assignee = state.users.find(person => person.id === action.assigneeId && !person.archived)
      const name = action.name?.trim()
      requireRule(name && assignee, 'Укажите название и исполнителя.')
      requireRule(actor.id === assignee.id || canManageClubTask(actor, assignee), 'Выберите исполнителя своего департамента.')
      result = {
        id: crypto.randomUUID(), name, description: action.description.trim(), status: 'todo',
        assigneeId: assignee.id, department: assignee.department, inBacklog: action.inBacklog === 'true',
        due: action.due || null, updatedAt: at,
      }
      tasks.push(result)
      description = `Добавлена задача «${name}»`
      break
    }
    case 'scheduleTask': {
      requireRule(task, 'Задача не найдена.')
      if (project) {
        requireRule(canEditProject(actor, project), 'Планировать задачи может только лид проекта.')
        requireRule(!task.sprintId && sprint && isCurrent(sprint), 'Выберите задачу бэклога и текущий спринт.')
        task.sprintId = sprint.id
        description = `«${task.name}» добавлена в спринт`
      } else {
        requireRule(task.inBacklog && !task.archivedAt, 'Задача не в бэклоге.')
        requireRule(canManageClubTask(actor, task) || actor.id === task.assigneeId, 'У вас нет доступа к этой задаче.')
        task.inBacklog = false
        description = `«${task.name}» добавлена на доску`
      }
      task.updatedAt = at
      result = task
      break
    }
    case 'archiveClubTask': {
      requireRule(task?.status === 'done' && !task.archivedAt, 'В архив можно перенести выполненную задачу.')
      requireRule(canManageClubTask(actor, task), 'Архивировать задачу может хэд её департамента.')
      task.archivedAt = at
      result = task
      description = `«${task.name}» перенесена в архив`
      break
    }
    case 'archiveProject': {
      requireRule(project?.status === 'done', 'В архив можно перенести завершённый проект.')
      requireRule(actor.id === project.leadId, 'Архивировать проект может только лид.')
      project.archivedAt = at
      result = project
      description = `Проект «${project.name}» перенесён в архив`
      break
    }
    case 'startSprint': {
      requireRule(project && canEditProject(actor, project) && sprint, 'Запустить спринт может лид проекта.')
      result = applyAction(state, actorId, { ...action, type: 'setSprintStatus', status: 'active' })
      description = `Начат спринт «${sprint.name}»`
      break
    }
    case 'finishSprint': {
      requireRule(project && canEditProject(actor, project), 'Завершить спринт может только лид.')
      requireRule(sprint && isCurrent(sprint), 'Выберите текущий спринт.')
      const open = tasks.filter(item => item.sprintId === sprintId && item.status !== 'done')
      requireRule(!open.length || sprint.end < dayKey(now), 'До окончания срока завершите все задачи спринта.')
      for (const item of open) {
        item.sprintId = null
        item.updatedAt = at
      }
      sprint.status = 'done'
      result = sprint
      description = `«${sprint.name}» завершён${open.length ? '. Открытые задачи возвращены в бэклог' : ''}`
      break
    }
    case 'changeDepartment': {
      const person = state.users.find(item => item.id === action.memberId && !item.archived)
      requireRule(person && departments.includes(action.department), 'Выберите участника и департамент.')
      requireRule(actor.role === 'club-head' ||
        (actor.role === 'department-head' && actor.department === action.department),
      'Назначить участника в этот департамент может его хэд.')
      requireRule(person.role === 'member' || person.department === action.department,
        'Сначала передайте права хэда, затем меняйте его департамент.')
      person.department = action.department
      if (person.department === 'DSC Lab') person.inLab = true
      return person
    }
    case 'setDepartmentHead': {
      const person = state.users.find(item => item.id === action.memberId && !item.archived)
      requireRule(actor.role === 'club-head', 'Менять хэдов может только хэд клуба.')
      requireRule(person && person.role !== 'club-head' && person.department === action.department,
        'Выберите участника этого департамента.')
      const previous = state.users.find(item => item.department === person.department && item.role === 'department-head')
      if (previous) previous.role = 'member'
      person.role = 'department-head'
      return person
    }
    case 'createWorkspace':
      result = applyAction(state, actorId, action)
      result.createdAt = at
      description = `Создан проект «${result.name}»`
      break
    case 'updateWorkspace':
    case 'completeWorkspace':
    case 'addMember':
    case 'createTask':
      requireRule(project && canEditProject(actor, project), 'Это действие доступно лиду проекта.')
      result = applyAction(state, actorId, action)
      if (type === 'createTask') result.updatedAt = at
      description = ({
        updateWorkspace: 'Обновлён проект',
        completeWorkspace: 'Проект завершён',
        addMember: 'В команду добавлен участник',
        createTask: `Создана задача «${result.name}»`,
      })[type]
      break
    case 'createSprint':
      requireRule(project && canEditProject(actor, project), 'Это действие доступно лиду проекта.')
      result = applyAction(state, actorId, action)
      if (!currentSprint(project) && nextSprint(project) === result && result.start <= dayKey(now)) {
        result.status = 'active'
      }
      description = `Создан спринт «${result.name}»`
      break
    default:
      throw new Error('Неизвестное действие.')
  }
  state.history.unshift({ id: crypto.randomUUID(), workspaceId: project?.id ??
    (type === 'createWorkspace' ? result.id : null), actorId, at, description })
  if (taskActions.has(type)) rememberRecentTask(state, actorId, {
    workspaceId: project?.id ?? null, taskId: result.id,
  }, now)
  return result
}

function offsetDate(days) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return dayKey(date)
}

export function createFlowDemo() {
  const state = structuredClone(demoState())
  const heads = new Set(['ivan', 'max', 'lera', 'daria'])
  for (const person of state.users) {
    person.role = person.id === 'alina' ? 'club-head' : heads.has(person.id) ? 'department-head' : 'member'
  }
  const tasks = [
    { id: 'check-form', name: 'Проверить форму', status: 'todo', assigneeId: 'timur', due: offsetDate(2) },
    { id: 'dashboard', name: 'Собрать дашборд', status: 'doing', assigneeId: 'katya', due: offsetDate(4) },
    { id: 'announcement', name: 'Согласовать анонс', status: 'review', assigneeId: 'ivan', due: offsetDate(1) },
    { id: 'data', name: 'Собрать данные', status: 'done', assigneeId: 'ivan', due: offsetDate(-1) },
    { id: 'materials', name: 'Обновить материалы', status: 'todo', assigneeId: 'katya', due: null },
  ]
  const baseProject = {
    kind: 'project', department: 'PR', leadId: 'ivan', memberIds: ['ivan', 'katya', 'timur'],
    status: 'active', tasks: [], sprints: [],
  }
  const workshop = {
    ...baseProject, id: 'ds-workshop', number: 9, name: 'Воркшоп по DS',
    description: 'Анонс и материалы для воркшопа', createdAt: offsetDate(-8),
    sprints: [
      { id: 'ds-previous', name: 'Спринт 3 · Материалы', start: offsetDate(-12), end: offsetDate(-6),
        status: 'done', responsibilities: {} },
      { id: 'ds-sprint', name: 'Спринт 4 · Подготовка воркшопа', start: offsetDate(-5), end: offsetDate(5),
        status: 'active', responsibilities: {} },
    ],
    tasks: tasks.map((task, index) => ({ ...task, number: index + 1, description: '', dependencies: [],
      sprintId: task.id === 'materials' ? null : 'ds-sprint' })),
  }
  state.workspaces.push(workshop, {
    ...baseProject, id: 'pr-digest', number: 10, name: 'Клубный дайджест',
    description: 'Итоги месяца для участников клуба', createdAt: offsetDate(-10),
  }, {
    ...baseProject, id: 'pr-onboarding', number: 11, name: 'Набор в клуб',
    description: 'Посты и форма для новых участников', createdAt: offsetDate(-18), status: 'done',
  })
  for (const project of state.workspaces) {
    project.createdAt ??= offsetDate(-20 - project.number)
  }
  const clubSamples = [
    ['Проверить описание клуба', 'katya', 'todo'], ['Обновить ссылки', 'timur', 'todo'],
    ['Подготовить шаблон поста', 'daria', 'todo'], ['Собрать фото с лекции', 'lera', 'doing'],
    ['Сверить список участников', 'max', 'doing'], ['Разобрать обратную связь', 'alina', 'doing'],
    ['Подготовить текст анонса', 'ivan', 'review'], ['Проверить форму записи', 'katya', 'review'],
    ['Согласовать карточки встречи', 'daria', 'review'], ['Обновить контакты', 'ivan', 'done'],
    ['Загрузить запись встречи', 'lera', 'done'], ['Отправить материалы', 'timur', 'done'],
    ['Собрать идеи на январь', 'ivan', 'todo'],
  ]
  state.clubTasks = clubSamples.map(([name, assigneeId, status], index) => ({
    id: 'club-' + index, name, assigneeId, status, description: '',
    department: state.users.find(person => person.id === assigneeId).department,
    inBacklog: index === 12, due: [0, 6, 9].includes(index) ? offsetDate(index % 3 + 2) : null,
    updatedAt: new Date(Date.now() - (index % 3) * 86_400_000).toISOString(),
  }))
  state.history = []
  state.recent = []
  return state
}
