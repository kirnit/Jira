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
const taskActions = new Set(['moveTask', 'scheduleTask', 'createClubTask', 'archiveClubTask', 'createTask', 'attachTaskPdf', 'assignTask'])
export const maxPdfSize = 15 * 1024 * 1024

const historyKinds = {
  createWorkspace: 'plus', createTask: 'plus', createClubTask: 'plus', createSprint: 'plus',
  deleteTask: 'cross', deleteClubTask: 'cross', deleteWorkspace: 'cross', deleteSprint: 'cross',
  finishSprint: 'check', completeWorkspace: 'check',
  archiveClubTask: 'archive', archiveProject: 'archive',
  scheduleTask: 'transfer', updateWorkspace: 'edit', startSprint: 'play',
  assignTask: 'person', addMember: 'person',
  attachTaskPdf: 'file',
}

export function historyEventIcon(event) {
  if (event.type === 'moveTask') {
    if (event.status === 'done') return 'check'
    if (event.status === 'review') return 'eye'
    return 'transfer'
  }
  if (Object.hasOwn(historyKinds, event.type)) return historyKinds[event.type]
  const text = event.description ?? ''
  if (/^(Создан[ао]?|Добавлена задача)(?:\s|$)/u.test(text)) return 'plus'
  if (/^Удал[её]н/u.test(text)) return 'cross'
  if (/^Начат спринт /u.test(text)) return 'play'
  if (/→ Выполнено$|^«.*» завершён(?:\.|$)|^Проект завершён$/u.test(text)) return 'check'
  if (/→ На проверке$/u.test(text)) return 'eye'
  if (/→ |^«.*» добавлена (?:на доску|в спринт)/u.test(text)) return 'transfer'
  if (/перенес[её]н[ао]? в архив$/u.test(text)) return 'archive'
  if (/^Обновлён проект$/u.test(text)) return 'edit'
  if (/^В команду добавлен участник$/u.test(text)) return 'person'
  if (/^Прикреплён PDF к задаче /u.test(text)) return 'file'
  return 'activity'
}

function isPersonalClubTask(actor, task) {
  return task.createdBy === actor.id && (!task.assigneeId || task.assigneeId === actor.id)
}

export function canScheduleClubTask(actor, task) {
  return task.inBacklog && !task.archivedAt &&
    (canManageClubTask(actor, task) || task.assigneeId === actor.id || isPersonalClubTask(actor, task))
}

function taskIsReadOnly(task, project) {
  return task.archivedAt || project?.archivedAt || project?.status === 'done' ||
    project?.sprints.some(sprint => sprint.id === task.sprintId && sprint.status === 'done')
}

export function taskAssignees(state, actor, project, task) {
  if (task && taskIsReadOnly(task, project)) return null
  if (project) {
    return canEditProject(actor, project)
      ? state.users.filter(person => !person.archived && project.memberIds.includes(person.id)) : null
  }
  if (!task || canManageClubTask(actor, task)) {
    return state.users.filter(person => !person.archived &&
      (person.id === actor.id || canManageClubTask(actor, person)))
  }
  return isPersonalClubTask(actor, task) ? [actor] : null
}

export function taskDeadlineState(task, now = new Date()) {
  if (!task.due || task.status === 'done' || task.archivedAt) return ''
  const deadline = new Date(task.due + 'T23:59:59.999')
  const remaining = deadline - now
  if (remaining <= 0) return 'overdue'
  return remaining < 86_400_000 ? 'urgent' : ''
}

export function taskGraph(tasks) {
  const byId = new Map(tasks.map(task => [task.id, task]))
  const parents = new Map()
  const children = new Map()
  const edges = []
  for (const task of tasks) {
    for (const id of new Set(task.dependencies)) {
      if (id === task.id || !byId.has(id)) continue
      edges.push({ from: id, to: task.id })
      if (!parents.has(task.id)) parents.set(task.id, [])
      if (!children.has(id)) children.set(id, [])
      parents.get(task.id).push(id)
      children.get(id).push(task.id)
    }
  }
  const independent = tasks.filter(task => !parents.has(task.id) && !children.has(task.id))
  const remaining = byId.size - independent.length
  const levels = []
  const pending = new Map([...parents].map(([id, ids]) => [id, ids.length]))
  let layer = tasks.filter(task => children.has(task.id) && !parents.has(task.id))
  let positioned = 0
  while (layer.length) {
    levels.push(layer)
    positioned += layer.length
    const next = []
    for (const task of layer) {
      for (const child of children.get(task.id) ?? []) {
        const count = pending.get(child) - 1
        pending.set(child, count)
        if (!count) next.push(byId.get(child))
      }
    }
    layer = next
  }
  const unresolved = positioned < remaining ? tasks.filter(task => pending.get(task.id) > 0) : []
  return { levels, edges, parents, independent, unresolved }
}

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
  if (taskIsReadOnly(task, project) ||
      project?.sprints.some(sprint => sprint.id === task.sprintId && sprint.status === 'planned')) {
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

export function canAttachTaskPdf(actor, task, project) {
  if (taskIsReadOnly(task, project)) return false
  return task.assigneeId === actor.id || (project ? canEditProject(actor, project)
    : canManageClubTask(actor, task) || isPersonalClubTask(actor, task))
}

function validatePdf(attachment) {
  requireRule(attachment?.id && attachment.name && Number.isInteger(attachment.size) &&
    attachment.size > 0 && attachment.size <= maxPdfSize, 'Прикрепите PDF размером до 15 МБ.')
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
  if (action.attachment || type === 'attachTaskPdf') validatePdf(action.attachment)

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
      const assignee = taskAssignees(state, actor).find(person => person.id === action.assigneeId)
      const name = action.name?.trim()
      requireRule(name, 'Укажите название задачи.')
      requireRule(!action.assigneeId || assignee, 'Выберите допустимого исполнителя задачи.')
      result = {
        id: crypto.randomUUID(), name, description: action.description.trim(), status: 'todo',
        assigneeId: assignee?.id ?? null, department: assignee?.department ?? actor.department,
        createdBy: actor.id, inBacklog: action.inBacklog === 'true',
        due: action.due || null, updatedAt: at,
      }
      if (action.attachment) result.attachment = action.attachment
      tasks.push(result)
      description = `Добавлена задача «${name}»`
      break
    }
    case 'assignTask': {
      requireRule(task, 'Задача не найдена.')
      const eligible = taskAssignees(state, actor, project, task)
      requireRule(eligible, 'У вас нет права назначать исполнителя этой задачи.')
      const assignee = eligible.find(person => person.id === action.assigneeId)
      requireRule(!action.assigneeId || assignee, 'Выберите допустимого исполнителя задачи.')
      const assigneeId = assignee?.id ?? null
      if ((task.assigneeId ?? null) === assigneeId) return task
      task.assigneeId = assigneeId
      if (!project && assignee) task.department = assignee.department
      task.updatedAt = at
      result = task
      description = assignee ? `Назначен исполнитель задачи «${task.name}» · ${assignee.name}`
        : `Снят исполнитель задачи «${task.name}»`
      break
    }
    case 'attachTaskPdf':
      requireRule(task && canAttachTaskPdf(actor, task, project), 'Прикрепить PDF может исполнитель или тот, кто управляет задачей.')
      task.attachment = action.attachment
      task.updatedAt = at
      result = task
      description = `Прикреплён PDF к задаче «${task.name}»`
      break
    case 'scheduleTask': {
      requireRule(task, 'Задача не найдена.')
      if (project) {
        requireRule(canEditProject(actor, project), 'Планировать задачи может только лид проекта.')
        requireRule(!task.sprintId && sprint && isCurrent(sprint), 'Выберите задачу бэклога и текущий спринт.')
        task.sprintId = sprint.id
        description = `«${task.name}» добавлена в спринт`
      } else {
        requireRule(task.inBacklog && !task.archivedAt, 'Задача не в бэклоге.')
        requireRule(canScheduleClubTask(actor, task), 'У вас нет доступа к этой задаче.')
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
      if (type === 'createTask' && action.assigneeId) {
        requireRule(taskAssignees(state, actor, project).some(person => person.id === action.assigneeId),
          'Выберите исполнителя из команды.')
      }
      result = applyAction(state, actorId, action)
      if (type === 'createTask') {
        result.updatedAt = at
        if (action.attachment) result.attachment = action.attachment
      }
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
    (type === 'createWorkspace' ? result.id : null), actorId, at, type, status, description })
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
