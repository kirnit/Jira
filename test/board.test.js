import test from 'node:test'
import assert from 'node:assert/strict'
import { applyAction, blockers, prepareState, sprintStatus } from '../src/board.js'
import { demoState } from '../src/demo.js'

test('зависимость между задачами спринта и проекта разблокируется после сдачи обоих предшественников', () => {
  const state = demoState()
  const workspace = state.workspaces[0]
  const dependent = workspace.tasks.find(task => task.id === 'task-7')
  const advance = (actor, taskId) => applyAction(state, actor, { type: 'advanceTask', workspaceId: workspace.id, taskId })
  assert.throws(() => advance('pavel', dependent.id), /предшественники/)
  assert.throws(() => advance('alina', 'task-4'), /исполнитель/)
  advance('max', 'task-4')
  assert.equal(blockers(workspace, dependent).length, 1)
  advance('alina', 'task-6')
  advance('alina', 'task-6')
  assert.equal(blockers(workspace, dependent).length, 0)
  assert.equal(advance('pavel', dependent.id).status, 'doing')
  assert.equal(advance('pavel', dependent.id).status, 'done')
})

test('спринт проверяет даты, а тимлид может назначать задачи только участникам своей команды', () => {
  const state = demoState()
  const workspace = state.workspaces[1]
  const act = (actor, type, fields) => applyAction(state, actor, { type, workspaceId: workspace.id, ...fields })
  assert.throws(() => act('max', 'createSprint', { name: 'Спринт', start: '2026-02-30', end: '2026-03-04' }), /даты/)
  const sprint = act('max', 'createSprint', { name: 'Спринт', start: '2026-12-15', end: '2026-12-22' })
  const task = { name: 'Задача', description: '', sprintId: sprint.id, assigneeId: 'alina', dependencies: [] }
  assert.throws(() => act('alina', 'createTask', task), /тимлиду/)
  assert.throws(() => act('max', 'createTask', { ...task, assigneeId: 'lera' }), /команды/)
  assert.equal(act('max', 'createTask', task).due, null)
  act('max', 'transferLead', { memberId: 'alina' })
  assert.equal(act('alina', 'createTask', { ...task, sprintId: '' }).sprintId, null)
})

test('прежний хакатон становится проектом с общей командой и доской', () => {
  const state = prepareState({ workspaces: [{
    id: 'legacy-hackathon', kind: 'hackathon', status: 'running', leadId: 'alina',
    registrations: ['alina', 'ivan'], memberIds: ['alina', 'lera'], teams: [{ memberIds: ['max'] }],
    tasks: [{ id: 'existing-task' }],
  }] })
  const [project] = state.workspaces
  assert.equal(project.id, 'legacy-hackathon')
  assert.equal(project.kind, 'project')
  assert.equal(project.department, 'Хакатоны')
  assert.equal(project.status, 'active')
  assert.deepEqual(project.memberIds, ['alina', 'lera', 'ivan', 'max'])
  assert.deepEqual(project.sprints, [])
  assert.deepEqual(project.tasks, [{ id: 'existing-task' }])
})

test('General и хакатоны используют общую доску и принимают людей из разных департаментов', () => {
  const state = demoState()
  const create = department => applyAction(state, 'alina', { type: 'createWorkspace', name: 'Тест', description: '', department })
  for (const department of ['General', 'Хакатоны']) {
    const project = create(department)
    assert.equal(project.kind, 'project')
    applyAction(state, 'alina', { type: 'addMember', workspaceId: project.id, memberId: 'daria' })
    const task = applyAction(state, 'alina', {
      type: 'createTask', workspaceId: project.id, name: 'Задача', description: '', assigneeId: 'daria', dependencies: [],
    })
    assert.equal(task.assigneeId, 'daria')
  }
  assert.throws(() => create('SMM'), /своём департаменте/)
})

test('тимлид может переименовать и перенести проект с сохранением задач и спринтов', () => {
  const state = demoState()
  const project = state.workspaces[0]
  const update = (actor, department, leadId) => applyAction(state, actor, {
    type: 'updateWorkspace', workspaceId: project.id, name: 'Смена департамента', description: 'Новое описание', department, leadId,
  })
  const original = structuredClone(project)
  assert.throws(() => update('max', 'General'), /тимлиду/)
  assert.throws(() => update('alina', 'PR', 'daria'), /нового тимлида/)
  assert.deepEqual(project, original)
  update('alina', 'General')
  assert.deepEqual(project.memberIds, original.memberIds)
  update('alina', 'PR', 'ivan')
  assert.equal(project.department, 'PR')
  assert.equal(project.name, 'Смена департамента')
  assert.equal(project.description, 'Новое описание')
  assert.equal(project.leadId, 'ivan')
  assert.deepEqual(project.memberIds, ['ivan'])
  assert.deepEqual(project.tasks, original.tasks.map(task => ({ ...task, assigneeId: 'ivan' })))
  assert.deepEqual(project.sprints.map(sprint => sprint.id), original.sprints.map(sprint => sprint.id))
})

test('цвет спринта определяется по датам, включая дни начала и окончания', () => {
  const sprint = { start: '2026-12-15', end: '2026-12-19' }
  assert.equal(sprintStatus(sprint, '2026-12-14').tone, 'red')
  assert.equal(sprintStatus(sprint, '2026-12-15').tone, 'yellow')
  assert.equal(sprintStatus(sprint, '2026-12-19').tone, 'yellow')
  assert.equal(sprintStatus(sprint, '2026-12-20').tone, 'green')
  assert.equal(sprintStatus({ ...sprint, id: 'later' }, '2026-12-16', 'earlier').name, 'Пересекается с текущим')
})

test('новый спринт может начаться только после последней даты в расписании проекта', () => {
  const state = demoState()
  const project = state.workspaces[1]
  project.sprints = [
    { start: '2026-12-15', end: '2026-12-19' },
    { start: '2026-12-01', end: '2026-12-06' },
  ]
  const create = start => applyAction(state, 'max', {
    type: 'createSprint', workspaceId: project.id, name: 'Следующий спринт', start, end: '2026-12-24',
  })
  for (const date of ['2026-12-07', '2026-12-18', '2026-12-19']) {
    assert.throws(() => create(date), /после окончания последнего спринта/)
  }
  assert.equal(project.sprints.length, 2)
  assert.equal(create('2026-12-20').start, '2026-12-20')
})

test('к проекту можно добавить только участника его департамента, включая дополнительный DSC Lab', () => {
  const state = demoState()
  const add = (workspaceId, memberId, actorId = 'alina') => applyAction(state, actorId, { type: 'addMember', workspaceId, memberId })

  assert.throws(() => add('club-analytics', 'daria'), /департамента проекта/)
  assert.ok(add('ml-library', 'pavel', 'max').memberIds.includes('pavel'))
  assert.throws(() => add('lab-experiments', 'pavel'), /департамента проекта/)
  assert.ok(add('lab-experiments', 'daria').memberIds.includes('daria'))
  assert.ok(add('lab-experiments', 'nina').memberIds.includes('nina'))
})

test('сохранённый проект D&M очищается от чужих департаментов с сохранением задач', () => {
  const task = { id: 'existing-task', assigneeId: 'pr', status: 'doing', sprintId: 'sprint', dependencies: ['other-task'] }
  const state = prepareState({
    users: [
      { id: 'member', department: 'D&N' },
      { id: 'pr', department: 'PR', inLab: true },
      { id: 'events', department: 'EVENTS' },
      { id: 'smm', department: 'SMM' },
    ],
    workspaces: [
      {
        id: 'project', kind: 'project', department: 'DNM', leadId: 'pr', memberIds: ['pr', 'member', 'events', 'smm'],
        tasks: [task], sprints: [{ id: 'sprint', responsibilities: { pr: { role: 'Аналитик' }, member: { role: 'Разработчик' } } }],
      },
      { id: 'lab', kind: 'project', department: 'DSC Lab', leadId: 'pr', memberIds: ['pr'] },
    ],
  })
  const [project, lab] = state.workspaces

  assert.equal(state.users[0].department, 'D&M')
  assert.equal(project.department, 'D&M')
  assert.deepEqual(project.memberIds, ['member'])
  assert.equal(project.leadId, 'member')
  assert.deepEqual(project.tasks, [
    { id: 'existing-task', assigneeId: 'member', status: 'doing', sprintId: 'sprint', dependencies: ['other-task'] },
  ])
  assert.deepEqual(project.sprints[0].responsibilities, { member: { role: 'Разработчик' } })
  assert.deepEqual(lab.memberIds, ['pr'])
  const corrected = structuredClone(state)
  assert.deepEqual(prepareState(state), corrected)
})
