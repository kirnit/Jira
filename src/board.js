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

const sprintStatuses = {
  current: { name: 'Текущий', tone: 'yellow' },
  past: { name: 'Завершён', tone: 'green' },
  future: { name: 'Предстоящий', tone: 'red' },
  overlap: { name: 'Пересекается с текущим', tone: 'red' },
}

export function sprintStatus(sprint, today, currentId = sprint.id) {
  if (sprint.end < today) return sprintStatuses.past
  if (sprint.start > today) return sprintStatuses.future
  return sprint.id === currentId ? sprintStatuses.current : sprintStatuses.overlap
}

export function lastSprintEnd(sprints) {
  return sprints.reduce((latest, sprint) => sprint.end > latest ? sprint.end : latest, '')
}

export const taskStatuses = [
  { id: 'todo', name: 'К выполнению', tone: 'gray' },
  { id: 'doing', name: 'В работе', tone: 'purple' },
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

export function prepareState(state) {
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

export function applyAction(state, actorId, action) {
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
  requireRule(workspace.status !== 'done', 'Рабочая область уже завершена.')

  if (type === 'advanceTask') {
    const task = workspace.tasks.find(item => item.id === action.taskId)
    requireRule(task && task.assigneeId === actorId, 'Статус может менять исполнитель задачи.')
    requireRule(task.status !== 'done', 'Задача уже выполнена.')
    requireRule(!blockers(workspace, task).length, 'Сначала должны быть выполнены задачи-предшественники.')
    task.status = task.status === 'todo' ? 'doing' : 'done'
    return task
  }

  requireRule(workspace.leadId === actorId, 'Это действие доступно тимлиду.')
  switch (type) {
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
      workspace.status = 'done'
      break
    }
    case 'createSprint': {
      validateDates(start, end)
      requireRule(start > lastSprintEnd(workspace.sprints), 'Новый спринт должен начаться после окончания последнего спринта.')
      const sprint = { id: crypto.randomUUID(), name: requiredText(name, 'Укажите название спринта.'), start, end, responsibilities: {} }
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
      requireRule(!action.sprintId || workspace.sprints.some(sprint => sprint.id === action.sprintId), 'Спринт не найден.')
      requireRule(!action.due || validDate(action.due), 'Укажите корректный дедлайн.')
      const dependencies = [...new Set(action.dependencies)]
      requireRule(dependencies.every(id => workspace.tasks.some(task => task.id === id)), 'Выберите существующие задачи этой доски.')
      const task = {
        id: crypto.randomUUID(),
        number: Math.max(0, ...workspace.tasks.map(item => item.number)) + 1,
        name: requiredText(name, 'Укажите название задачи.'),
        description: action.description.trim(),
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
