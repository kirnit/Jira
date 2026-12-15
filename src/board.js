export const labDepartment = 'DSC Lab'
export const departments = ['EVENTS', 'PR', 'SMM', 'D&M', labDepartment]
const previousDepartmentNames = new Set(['D&N', 'DNM'])

export function belongsToDepartment(person, department) {
  return department === labDepartment ? person.inLab === true : person.department === department
}

export const taskStatuses = [
  { id: 'todo', name: 'К выполнению', tone: 'gray' },
  { id: 'doing', name: 'В работе', tone: 'purple' },
  { id: 'done', name: 'Выполнено', tone: 'green' },
]

export const hackathonStatuses = [
  { id: 'open', name: 'Открыта регистрация', tone: 'purple' },
  { id: 'running', name: 'Идут сейчас', tone: 'orange' },
  { id: 'done', name: 'Завершились', tone: 'green' },
]

function reconcileDevelopmentTeam(project, eligibleIds) {
  const memberIds = project.memberIds.filter(id => eligibleIds.includes(id))
  if (!memberIds.length && !eligibleIds.length) return

  if (!eligibleIds.includes(project.leadId)) project.leadId = memberIds[0] ?? eligibleIds[0]
  if (!memberIds.includes(project.leadId)) memberIds.unshift(project.leadId)
  project.memberIds = memberIds

  for (const task of project.tasks ?? []) {
    if (!memberIds.includes(task.assigneeId)) task.assigneeId = project.leadId
  }
  for (const sprint of project.sprints ?? []) {
    sprint.responsibilities = Object.fromEntries(
      Object.entries(sprint.responsibilities).filter(([id]) => memberIds.includes(id)),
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
    if (workspace.kind === 'project' && workspace.department === 'D&M') reconcileDevelopmentTeam(workspace, developmentIds)
    if (workspace.kind !== 'hackathon' || workspace.teams) continue
    const formerTeam = workspace.memberIds?.length > 1 ? [...workspace.memberIds] : []
    workspace.participantIds = [...new Set([...(workspace.registrations ?? []), ...formerTeam])]
    workspace.teams = formerTeam.length ? [{ id: 'existing-team', name: 'Основная команда', memberIds: formerTeam }] : []
    workspace.lineupLocked = workspace.status !== 'open'
  }
  return state
}

export function teamFor(hackathon, userId) {
  return hackathon.teams.find(team => team.memberIds.includes(userId))
}

export function unassignedParticipants(hackathon) {
  return hackathon.participantIds.filter(id => !teamFor(hackathon, id))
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

function moveParticipant(hackathon, participantId, target) {
  const previous = teamFor(hackathon, participantId)
  if (previous === target) return
  if (previous) previous.memberIds = previous.memberIds.filter(id => id !== participantId)
  if (target) target.memberIds.push(participantId)
}

function applyHackathonAction(hackathon, actorId, action) {
  const organizer = hackathon.leadId === actorId
  const open = hackathon.status === 'open'
  const attending = hackathon.participantIds.includes(actorId)
  switch (action.type) {
    case 'lockLineup':
    case 'unlockLineup':
    case 'startHackathon':
      requireRule(organizer, 'Это действие доступно организатору.')
      requireRule(open, 'Хакатон уже начался.')
      if (action.type === 'unlockLineup') {
        hackathon.lineupLocked = false
        return hackathon
      }
      requireRule(!unassignedParticipants(hackathon).length, 'Сначала распределите участников без команды.')
      requireRule(hackathon.teams.some(team => team.memberIds.length), 'Добавьте участников хотя бы в одну команду.')
      hackathon.lineupLocked = true
      if (action.type === 'startHackathon') {
        hackathon.teams = hackathon.teams.filter(team => team.memberIds.length)
        hackathon.status = 'running'
      }
      return hackathon
    case 'completeWorkspace':
      requireRule(organizer, 'Это действие доступно организатору.')
      requireRule(hackathon.status === 'running', 'Сначала запустите хакатон.')
      hackathon.status = 'done'
      return hackathon
    case 'toggleParticipation':
    case 'createHackathonTeam':
    case 'joinHackathonTeam':
    case 'assignHackathonTeam':
    case 'leaveHackathonTeam':
      requireRule(open && !hackathon.lineupLocked, 'Состав команд закреплён.')
      break
    default:
      throw new Error('В хакатоне доступны команды и список участников.')
  }
  if (action.type === 'toggleParticipation') {
    if (attending) {
      moveParticipant(hackathon, actorId)
      hackathon.participantIds = hackathon.participantIds.filter(id => id !== actorId)
    } else hackathon.participantIds.push(actorId)
    return !attending
  }
  if (action.type === 'createHackathonTeam') {
    requireRule(attending || organizer, 'Сначала отметьте, что будете участвовать.')
    const name = requiredText(action.name, 'Укажите название команды.')
    requireRule(!hackathon.teams.some(team => team.name.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru')), 'Команда с таким названием уже есть.')
    const team = { id: crypto.randomUUID(), name, memberIds: [] }
    hackathon.teams.push(team)
    if (attending) moveParticipant(hackathon, actorId, team)
    return team
  }
  if (action.type === 'leaveHackathonTeam') {
    moveParticipant(hackathon, actorId)
    return hackathon
  }
  const team = hackathon.teams.find(item => item.id === action.teamId)
  requireRule(team, 'Выберите команду.')
  if (action.type === 'assignHackathonTeam') {
    requireRule(organizer, 'Это действие доступно организатору.')
    requireRule(hackathon.participantIds.includes(action.memberId), 'Выберите участника хакатона.')
    moveParticipant(hackathon, action.memberId, team)
  } else {
    requireRule(attending, 'Сначала отметьте, что будете участвовать.')
    moveParticipant(hackathon, actorId, team)
  }
  return hackathon
}

export function applyAction(state, actorId, action) {
  const actor = state.users.find(user => user.id === actorId)
  requireRule(actor && !actor.archived, 'Выберите участника клуба.')
  const { type, workspaceId, name, start, end } = action

  if (type === 'createWorkspace') {
    requireRule(['project', 'hackathon'].includes(action.kind), 'Выберите тип рабочей области.')
    requireRule(departments.includes(action.department), 'Выберите департамент.')
    if (action.kind === 'project') {
      requireRule(belongsToDepartment(actor, action.department), 'Проект можно создать в своём департаменте.')
    }
    const workspace = {
      id: crypto.randomUUID(),
      number: Math.max(0, ...state.workspaces.map(item => item.number)) + 1,
      kind: action.kind,
      department: action.department,
      name: requiredText(name, 'Укажите название.'),
      description: action.description.trim(),
      leadId: actorId,
    }
    if (action.kind === 'hackathon') {
      validateDates(start, end)
      Object.assign(workspace, { start, end, status: 'open', participantIds: [], teams: [], lineupLocked: false })
    } else Object.assign(workspace, { status: 'active', memberIds: [actorId], sprints: [], tasks: [] })
    state.workspaces.push(workspace)
    return workspace
  }

  const workspace = state.workspaces.find(item => item.id === workspaceId)
  requireRule(workspace, 'Рабочая область не найдена.')
  requireRule(workspace.status !== 'done', 'Рабочая область уже завершена.')
  if (workspace.kind === 'hackathon') return applyHackathonAction(workspace, actorId, action)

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
      requireRule(belongsToDepartment(person, workspace.department), 'В команду можно добавить только участника департамента проекта.')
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
