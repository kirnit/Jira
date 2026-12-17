export const labDepartment = 'DSC Lab'
export const departments = ['EVENTS', 'PR', 'SMM', 'D&M', labDepartment]
export const hackathonsCategory = 'Хакатоны'
export const generalCategory = 'General'
export const projectCategories = [...departments, hackathonsCategory, generalCategory]
const previousDepartmentNames = new Set(['D&N', 'DNM'])

export function belongsToDepartment(person, department) {
  return department === labDepartment ? person.inLab === true : person.department === department
}

export function canJoinProject(person, category) {
  return !person.archived && (category === generalCategory || category === hackathonsCategory || belongsToDepartment(person, category))
}

const sprintOrder = { done: 0, active: 1, planned: 2 }

export function sprintStatusConflict(workspace, sprint, status, isLead) {
  if (!isLead) return 'Управлять спринтами может только тимлид.'
  if (status !== 'active' && status !== 'done') return 'Выберите допустимое действие со спринтом.'
  if (status === sprint.status) return ''
  if (status === 'done') {
    if (sprint.status !== 'active') return 'Сначала сделайте спринт текущим.'
    if (workspace.tasks.some(task => task.sprintId === sprint.id && task.status !== 'done')) {
      return 'Сначала завершите все задачи спринта.'
    }
    return ''
  }
  if (workspace.sprints.some(item => item !== sprint && item.status === 'active')) {
    return 'Сначала завершите текущий спринт.'
  }
  if (workspace.sprints.some(item => item.start < sprint.start && item.status !== 'done')) {
    return 'Сначала завершите предыдущие спринты.'
  }
  if (workspace.sprints.some(item => item.start > sprint.start && item.status !== 'planned')) {
    return 'Последующий спринт уже начат или завершён.'
  }
  return ''
}

export function lastSprintEnd(sprints) {
  return sprints.reduce((latest, sprint) => sprint.end > latest ? sprint.end : latest, '')
}

const utcDay = 86_400_000
const dateTimestamp = date => Date.parse(date + 'T00:00:00Z')
const toDateString = timestamp => new Date(timestamp).toISOString().split('T')[0]

export function nextSprintStart(sprints) {
  const end = lastSprintEnd(sprints)
  return end ? toDateString(dateTimestamp(end) + utcDay) : ''
}

function repairSprintSchedule(sprints) {
  const chronological = [...sprints].sort((a, b) => a.start.localeCompare(b.start))
  let previousEnd = -Infinity
  for (const sprint of chronological) {
    let start = dateTimestamp(sprint.start)
    let end = dateTimestamp(sprint.end)
    if (start <= previousEnd) {
      const duration = end - start
      start = previousEnd + utcDay
      end = start + duration
      sprint.start = toDateString(start)
      sprint.end = toDateString(end)
    }
    previousEnd = end
  }
}

export const taskStatuses = [
  { id: 'todo', name: 'К выполнению', tone: 'gray' },
  { id: 'doing', name: 'В работе', tone: 'purple' },
  { id: 'review', name: 'Ожидает проверки', tone: 'orange' },
  { id: 'done', name: 'Выполнено', tone: 'green' },
]

function reconcileProjectTeam(project, eligibleIds, leadId) {
  const memberIds = project.memberIds.filter(id => eligibleIds.includes(id))
  project.leadId = leadId
  if (!memberIds.includes(project.leadId)) memberIds.unshift(project.leadId)
  project.memberIds = memberIds

  for (const task of project.tasks ?? []) {
    if (!memberIds.includes(task.assigneeId)) task.assigneeId = project.leadId
  }
  for (const sprint of project.sprints ?? []) {
    sprint.responsibilities = Object.fromEntries(
      Object.entries(sprint.responsibilities ?? {}).filter(([id]) => memberIds.includes(id)),
    )
  }
}

export function prepareState(state, now = new Date()) {
  const today = toDateString(now.getTime() - now.getTimezoneOffset() * 60_000)
  const users = state.users ?? []
  for (const person of users) {
    if (previousDepartmentNames.has(person.department)) person.department = 'D&M'
  }
  const developmentIds = users.filter(person => person.department === 'D&M' && !person.archived).map(person => person.id)
  for (const workspace of state.workspaces) {
    if (previousDepartmentNames.has(workspace.department)) workspace.department = 'D&M'
    if (workspace.kind === 'hackathon') {
      workspace.kind = 'project'
      workspace.department = hackathonsCategory
      workspace.status = workspace.status === 'done' ? 'done' : 'active'
      workspace.memberIds = [...new Set([
        workspace.leadId, ...(workspace.memberIds ?? []), ...(workspace.participantIds ?? []),
        ...(workspace.registrations ?? []), ...(workspace.teams ?? []).flatMap(team => team.memberIds),
      ].filter(Boolean))]
      workspace.tasks ??= []
      workspace.sprints ??= []
    }
    if (workspace.kind === 'project' && workspace.department === 'D&M' && developmentIds.length) {
      const currentLead = developmentIds.includes(workspace.leadId) ? workspace.leadId : null
      const leadId = currentLead ?? workspace.memberIds.find(id => developmentIds.includes(id)) ?? developmentIds[0]
      reconcileProjectTeam(workspace, developmentIds, leadId)
    }
    for (const task of workspace.tasks ?? []) {
      if (!task.sprintId && task.status === 'review') task.status = 'done'
    }
    if (workspace.sprints?.length > 1) repairSprintSchedule(workspace.sprints)
    const sprints = workspace.sprints ?? []
    const legacyActive = sprints.some(sprint => ['active', 'review'].includes(sprint.status)) ? null
      : sprints.find(sprint => !sprint.status && sprint.start <= today && sprint.end >= today)
    for (const sprint of sprints) {
      sprint.status ??= sprint === legacyActive ? 'active' : (sprint.end < today ? 'done' : 'planned')
      if (sprint.status === 'review') sprint.status = 'active'
    }
    for (const sprint of sprints) {
      if (sprint.status === 'active' && sprints.some(item => item.start < sprint.start && item.status !== 'done')) {
        sprint.status = 'planned'
      }
    }
  }
  return state
}

function requireRule(condition, message) {
  if (!condition) throw new Error(message)
}

function requiredText(value, message) {
  const text = value?.trim()
  requireRule(text, message)
  return text
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validateDates(start, end) {
  requireRule(validDate(start) && validDate(end) && start <= end, 'Укажите корректные даты начала и окончания.')
}

export function blockers(workspace, task) {
  return task.dependencies.map(id => workspace.tasks.find(item => item.id === id))
    .filter(item => item && item.status !== 'done')
}

function applyBoardAction(state, actorId, action) {
  const actor = state.users.find(user => user.id === actorId)
  requireRule(actor && !actor.archived, 'Выберите участника клуба.')
  const { type, workspaceId, name, start, end } = action

  if (type === 'createWorkspace') {
    requireRule(projectCategories.includes(action.department), 'Выберите категорию проекта.')
    requireRule(canJoinProject(actor, action.department), 'Проект можно создать в своём департаменте или общей категории.')
    const workspace = {
      id: crypto.randomUUID(),
      number: Math.max(0, ...state.workspaces.map(item => item.number)) + 1,
      kind: 'project',
      department: action.department,
      name: requiredText(name, 'Укажите название.'),
      description: action.description.trim(),
      leadId: actorId,
      status: 'active',
      createdAt: new Date().toISOString(),
      memberIds: [actorId],
      sprints: [],
      tasks: [],
    }
    state.workspaces.push(workspace)
    return workspace
  }

  const workspace = state.workspaces.find(item => item.id === workspaceId)
  requireRule(workspace, 'Рабочая область не найдена.')
  if (type === 'updateWorkspace') {
    requireRule(workspace.leadId === actorId, 'Это действие доступно тимлиду.')
    requireRule(projectCategories.includes(action.department), 'Выберите категорию проекта.')
    const updatedName = requiredText(name, 'Укажите название.')
    const description = action.description.trim()
    if (action.department !== workspace.department) {
      const eligibleIds = state.users.filter(person => canJoinProject(person, action.department)).map(person => person.id)
      const leadId = eligibleIds.includes(actorId) ? actorId : action.leadId
      requireRule(eligibleIds.includes(leadId), 'Выберите нового тимлида из департамента проекта.')
      reconcileProjectTeam(workspace, eligibleIds, leadId)
    }
    Object.assign(workspace, { name: updatedName, description, department: action.department })
    return workspace
  }
  if (type === 'archiveTask' || type === 'restoreTask') {
    requireRule(workspace.leadId === actorId, 'Управлять архивом может только тимлид.')
    const task = workspace.tasks.find(item => item.id === action.taskId)
    requireRule(task?.status === 'done', 'В архив можно отправить выполненную задачу.')
    task.archivedAt = type === 'archiveTask' ? new Date().toISOString() : null
    return task
  }
  requireRule(workspace.status !== 'done', 'Рабочая область уже завершена.')

  if (type === 'advanceTask') {
    const task = workspace.tasks.find(item => item.id === action.taskId)
    requireRule(task && task.assigneeId === actorId, 'Статус может менять исполнитель задачи.')
    requireRule(['todo', 'doing'].includes(task.status), 'Задача уже на проверке или выполнена.')
    requireRule(!blockers(workspace, task).length, 'Сначала должны быть выполнены задачи-предшественники.')
    if (task.status === 'todo') task.status = 'doing'
    else {
      const sprint = workspace.sprints.find(item => item.id === task.sprintId)
      requireRule(sprint?.status !== 'done', 'Сначала откройте завершённый спринт для проверки задач.')
      task.status = task.sprintId ? 'review' : 'done'
    }
    return task
  }

  if (type === 'setSprintStatus' || type === 'updateSprintDates') {
    requireRule(workspace.memberIds.includes(actorId), 'Это действие доступно участникам проекта.')
    const sprint = workspace.sprints.find(item => item.id === action.sprintId)
    requireRule(sprint, 'Спринт не найден.')

    if (type === 'updateSprintDates') {
      validateDates(start, end)
      const others = workspace.sprints.filter(item => item !== sprint)
      requireRule(!others.some(item => start <= item.end && item.start <= end), 'Выбранные даты пересекаются с другим спринтом.')
      const order = sprintOrder[sprint.status]
      requireRule(!others.some(item => item.start < start ? sprintOrder[item.status] > order : sprintOrder[item.status] < order),
        'Эти даты нарушат порядок завершённых, текущего и запланированных спринтов.')
      Object.assign(sprint, { start, end })
      return sprint
    }

    const conflict = sprintStatusConflict(workspace, sprint, action.status, workspace.leadId === actorId)
    requireRule(!conflict, conflict)
    sprint.status = action.status
    return sprint
  }

  requireRule(workspace.leadId === actorId, 'Это действие доступно тимлиду.')
  switch (type) {
    case 'approveTask':
    case 'returnTask': {
      const task = workspace.tasks.find(item => item.id === action.taskId)
      requireRule(task?.sprintId && task.status === 'review', 'Задача спринта должна ожидать проверки.')
      task.status = type === 'approveTask' ? 'done' : 'doing'
      return task
    }
    case 'assignBacklogTask': {
      const task = workspace.tasks.find(item => item.id === action.taskId)
      const sprint = workspace.sprints.find(item => item.id === action.sprintId)
      requireRule(task?.status === 'todo' && !task.sprintId && !task.archivedAt, 'Выберите задачу из бэклога.')
      requireRule(sprint && sprint.status !== 'done', 'Выберите открытый спринт.')
      task.sprintId = sprint.id
      return task
    }
    case 'addMember': {
      const person = state.users.find(user => user.id === action.memberId)
      requireRule(person && !person.archived, 'Участник не найден.')
      requireRule(!workspace.memberIds.includes(action.memberId), 'Участник уже в команде.')
      requireRule(canJoinProject(person, workspace.department), 'В команду можно добавить только участника департамента проекта.')
      workspace.memberIds.push(action.memberId)
      break
    }
    case 'transferLead': {
      requireRule(workspace.memberIds.includes(action.memberId), 'Выберите участника команды.')
      workspace.leadId = action.memberId
      break
    }
    case 'completeWorkspace': {
      requireRule(workspace.tasks.every(task => task.status === 'done'), 'Сначала завершите все задачи проекта, включая задачи спринтов.')
      workspace.status = 'done'
      break
    }
    case 'createSprint': {
      validateDates(start, end)
      requireRule(start > lastSprintEnd(workspace.sprints), 'Новый спринт должен начаться после окончания последнего спринта.')
      const sprint = {
        id: crypto.randomUUID(), name: requiredText(name, 'Укажите название спринта.'), start, end,
        status: 'planned', goals: action.goals?.trim() ?? '', responsibilities: {},
      }
      workspace.sprints.push(sprint)
      return sprint
    }
    case 'setResponsibility': {
      const sprint = workspace.sprints.find(item => item.id === action.sprintId)
      requireRule(sprint && workspace.memberIds.includes(action.memberId), 'Выберите спринт и участника команды.')
      sprint.responsibilities[action.memberId] = {
        role: requiredText(action.role, 'Укажите роль.'),
        area: requiredText(action.area, 'Укажите зону ответственности.'),
      }
      break
    }
    case 'createTask': {
      requireRule(workspace.memberIds.includes(action.assigneeId), 'Выберите исполнителя из команды.')
      const sprint = workspace.sprints.find(item => item.id === action.sprintId)
      requireRule(!action.sprintId || sprint, 'Спринт не найден.')
      requireRule(!sprint || sprint.status !== 'done', 'Добавить задачи можно в запланированный или текущий спринт.')
      requireRule(!action.due || validDate(action.due), 'Укажите корректный дедлайн.')
      const dependencies = [...new Set(action.dependencies)]
      requireRule(dependencies.every(id => workspace.tasks.some(task => task.id === id)), 'Выберите существующие задачи этой доски.')
      const task = {
        id: crypto.randomUUID(),
        number: Math.max(0, ...workspace.tasks.map(item => item.number)) + 1,
        name: requiredText(name, 'Укажите название задачи.'),
        description: action.description.trim(),
        track: action.track?.trim() ?? '',
        assigneeId: action.assigneeId,
        sprintId: action.sprintId || null,
        due: action.due || null,
        dependencies,
        status: 'todo',
      }
      workspace.tasks.push(task)
      return task
    }
    default:
      throw new Error('Неизвестное действие.')
  }
  return workspace
}


const historyActions = {
  createWorkspace: 'Создан проект',
  updateWorkspace: 'Изменён проект',
  completeWorkspace: 'Завершён проект',
  createSprint: 'Создан спринт',
  updateSprintDates: 'Изменены даты спринта',
  createTask: 'Создана задача',
  assignBacklogTask: 'Задача добавлена в спринт',
  approveTask: 'Задача принята',
  returnTask: 'Задача возвращена в работу',
  archiveTask: 'Задача перемещена в архив',
  restoreTask: 'Задача возвращена из архива',
  addMember: 'Добавлен участник',
  transferLead: 'Передана роль тимлида',
  setResponsibility: 'Изменены роли спринта',
}

export function applyAction(state, actorId, action) {
  const result = applyBoardAction(state, actorId, action)
  const project = action.type === 'createWorkspace' ? result : state.workspaces.find(item => item.id === action.workspaceId)
  let label = historyActions[action.type]
  if (action.type === 'setSprintStatus') label = result.status === 'done' ? 'Завершён спринт' : 'Назначен текущий спринт'
  if (action.type === 'advanceTask') label = taskStatuses.find(item => item.id === result.status).name
  if (label) {
    project.history ??= []
    project.history.unshift({
      id: crypto.randomUUID(), at: new Date().toISOString(), actorId, label,
      subject: result === project ? '' : result.name ?? '',
      taskId: project.tasks.includes(result) ? result.id : null,
    })
  }
  return result
}
