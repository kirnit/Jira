import test from 'node:test'
import assert from 'node:assert/strict'
import { applyAction, blockers, prepareState } from '../src/board.js'
import { demoState } from '../src/demo.js'

test('зависимость между задачами спринта и проекта разблокируется после сдачи обоих предшественников', () => {
  const state = demoState()
  const workspace = state.workspaces[0]
  const dependent = workspace.tasks.find(task => task.id === 'task-7')
  const advance = (actor, taskId) => applyAction(state, actor, { type: 'advanceTask', workspaceId: workspace.id, taskId })
  const review = (actor, type, taskId) => applyAction(state, actor, { type, workspaceId: workspace.id, taskId })
  assert.throws(() => advance('pavel', dependent.id), /предшественники/)
  assert.throws(() => advance('alina', 'task-4'), /исполнитель/)
  assert.equal(advance('max', 'task-4').status, 'review')
  assert.throws(() => review('max', 'approveTask', 'task-4'), /тимлиду/)
  assert.throws(() => advance('max', 'task-4'), /на проверке/)
  assert.equal(blockers(workspace, dependent).length, 2)
  assert.equal(review('alina', 'returnTask', 'task-4').status, 'doing')
  assert.throws(() => review('alina', 'approveTask', 'task-4'), /ожидать проверки/)
  advance('max', 'task-4')
  review('alina', 'approveTask', 'task-4')
  assert.equal(blockers(workspace, dependent).length, 1)
  advance('alina', 'task-6')
  advance('alina', 'task-6')
  review('alina', 'approveTask', 'task-6')
  assert.equal(blockers(workspace, dependent).length, 0)
  assert.equal(advance('pavel', dependent.id).status, 'doing')
  assert.equal(advance('pavel', dependent.id).status, 'review')
  assert.equal(review('alina', 'approveTask', dependent.id).status, 'done')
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

test('задачи вне спринта завершаются при сдаче без проверки', () => {
  const state = demoState()
  const project = state.workspaces[0]
  const task = applyAction(state, 'alina', {
    type: 'createTask', workspaceId: project.id, name: 'Задача проекта', description: '',
    assigneeId: 'max', dependencies: [],
  })
  const advance = () => applyAction(state, 'max', { type: 'advanceTask', workspaceId: project.id, taskId: task.id })
  assert.equal(advance().status, 'doing')
  assert.equal(advance().status, 'done')
  task.status = 'review'
  assert.throws(() => applyAction(state, 'alina', {
    type: 'approveTask', workspaceId: project.id, taskId: task.id,
  }), /спринта/)
  prepareState(state)
  assert.equal(task.status, 'done')
  assert.equal(project.tasks.find(item => item.id === 'task-5').status, 'review')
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

test('участники отправляют спринт на проверку, а тимлид принимает или возвращает его', () => {
  const state = demoState()
  const project = state.workspaces[0]
  const setStatus = (actor, sprintId, status) => applyAction(state, actor, {
    type: 'setSprintStatus', workspaceId: project.id, sprintId, status,
  })
  assert.throws(() => setStatus('max', 'sprint-1', 'done'), /только тимлид/)
  assert.throws(() => setStatus('lera', 'sprint-1', 'planned'), /участникам проекта/)
  assert.throws(() => setStatus('alina', 'sprint-2', 'active'), /уже есть текущий/)
  assert.throws(() => setStatus('alina', 'sprint-1', 'done'), /отправьте спринт на проверку/)
  assert.throws(() => setStatus('max', 'sprint-1', 'review'), /все задачи спринта/i)
  for (const [actorId, taskId] of [['max', 'task-4'], ['alina', 'task-6']]) {
    const task = project.tasks.find(item => item.id === taskId)
    if (task.status === 'todo') applyAction(state, actorId, { type: 'advanceTask', workspaceId: project.id, taskId })
    applyAction(state, actorId, { type: 'advanceTask', workspaceId: project.id, taskId })
  }
  const task5 = { workspaceId: project.id, taskId: 'task-5' }
  applyAction(state, 'alina', { ...task5, type: 'approveTask' })
  assert.throws(() => setStatus('max', 'sprint-1', 'review'), /все задачи спринта/i)
  applyAction(state, 'alina', { ...task5, type: 'resubmitTask' })
  assert.equal(setStatus('max', 'sprint-1', 'review').status, 'review')
  assert.throws(() => setStatus('max', 'sprint-1', 'done'), /только тимлид/)
  assert.throws(() => setStatus('max', 'sprint-1', 'active'), /только тимлид/)
  assert.throws(() => setStatus('max', 'sprint-2', 'active'), /спринт на проверке/)
  assert.throws(() => applyAction(state, 'alina', { ...task5, type: 'approveTask' }), /вместе со спринтом/)
  applyAction(state, 'alina', { ...task5, type: 'returnTask' })
  assert.equal(project.sprints.find(item => item.id === 'sprint-1').status, 'active')
  applyAction(state, 'nina', { ...task5, type: 'advanceTask' })
  assert.equal(setStatus('alina', 'sprint-1', 'review').status, 'review')
  assert.equal(setStatus('alina', 'sprint-1', 'done').status, 'done')
  assert.ok(project.tasks.filter(task => task.sprintId === 'sprint-1').every(task => task.status === 'done'))
  const task = project.tasks.find(item => item.id === 'task-4')
  task.status = 'doing'
  assert.throws(() => applyAction(state, 'max', {
    type: 'advanceTask', workspaceId: project.id, taskId: 'task-4',
  }), /откройте завершённый спринт/)
  task.status = 'done'
  const upcoming = setStatus('max', 'sprint-2', 'active')
  prepareState(state, new Date('2030-01-01T12:00:00Z'))
  assert.equal(upcoming.status, 'active')
  assert.equal(setStatus('alina', upcoming.id, 'planned').status, 'planned')
  assert.equal(setStatus('alina', 'sprint-1', 'active').status, 'active')
})

test('завершённый спринт с несданными задачами возвращается из архива в работу', () => {
  const state = demoState()
  const project = state.workspaces[0]
  const sprint = project.sprints.find(item => item.id === 'sprint-1')
  sprint.status = 'done'
  const upcoming = project.sprints.find(item => item.id === 'sprint-2')
  upcoming.status = 'active'

  prepareState(state)
  assert.equal(sprint.status, 'active')
  assert.equal(upcoming.status, 'planned')
  assert.equal(project.tasks.find(item => item.id === 'task-5').status, 'review')
})

test('участник может обновить даты спринта без пересечений и смены порядка статусов', () => {
  const state = demoState()
  const project = state.workspaces[0]
  project.sprints = [
    { id: 'sprint-0', status: 'done', start: '2026-12-01', end: '2026-12-06' },
    { id: 'sprint-1', status: 'active', start: '2026-12-08', end: '2026-12-12' },
    { id: 'sprint-2', status: 'planned', start: '2026-12-16', end: '2026-12-20' },
  ]
  const update = (actor, start, end) => applyAction(state, actor, {
    type: 'updateSprintDates', workspaceId: project.id, sprintId: 'sprint-1', start, end,
  })
  assert.throws(() => update('lera', '2026-12-09', '2026-12-14'), /участникам проекта/)
  assert.throws(() => update('max', '2026-12-09', '2026-12-16'), /пересекаются/)
  assert.throws(() => update('max', '2026-12-22', '2026-12-24'), /нарушат порядок/)
  const tasks = structuredClone(project.tasks)
  assert.deepEqual(update('max', '2026-12-09', '2026-12-14'), {
    id: 'sprint-1', status: 'active', start: '2026-12-09', end: '2026-12-14',
  })
  assert.deepEqual(project.tasks, tasks)
})

test('старым спринтам присваиваются статусы один раз при загрузке', () => {
  const state = { workspaces: [{ sprints: [
    { start: '2026-12-01', end: '2026-12-06' },
    { start: '2026-12-14', end: '2026-12-19' },
    { start: '2026-12-20', end: '2026-12-25' },
  ] }] }
  prepareState(state, new Date('2026-12-16T12:00:00Z'))
  prepareState(state, new Date('2026-12-24T12:00:00Z'))
  assert.deepEqual(state.workspaces[0].sprints.map(sprint => sprint.status), ['done', 'active', 'planned'])
})

test('нельзя пропустить запланированный спринт или вернуть предыдущий после запуска следующего', () => {
  const state = demoState()
  const project = state.workspaces[0]
  const setStatus = (sprintId, status) => applyAction(state, 'alina', {
    type: 'setSprintStatus', workspaceId: project.id, sprintId, status,
  })

  setStatus('sprint-1', 'planned')
  assert.throws(() => setStatus('sprint-2', 'active'), /завершите предыдущие/)
  assert.throws(() => setStatus('sprint-2', 'done'), /завершите предыдущие/)
  const later = project.sprints.find(sprint => sprint.id === 'sprint-2')
  later.status = 'active'
  prepareState(state)
  assert.equal(later.status, 'planned')
  setStatus('sprint-1', 'active')
  for (const task of project.tasks.filter(item => item.sprintId === 'sprint-1')) task.status = 'review'
  setStatus('sprint-1', 'review')
  setStatus('sprint-1', 'done')
  assert.equal(setStatus('sprint-2', 'active').status, 'active')
  assert.throws(() => setStatus('sprint-1', 'planned'), /верните последующие/)
})

test('проект можно завершить только после выполнения задач спринтов и задач вне спринтов', () => {
  const state = demoState()
  const project = state.workspaces[0]
  const complete = () => applyAction(state, 'alina', { type: 'completeWorkspace', workspaceId: project.id })
  assert.throws(complete, /все задачи проекта/)
  for (const task of project.tasks) task.status = 'done'
  const direct = project.tasks.find(task => !task.sprintId)
  direct.status = 'doing'
  assert.throws(complete, /все задачи проекта/)
  direct.status = 'done'
  assert.equal(complete().status, 'done')
})

test('пересечения в сохранённых спринтах устраняются без потери длительности или задач', () => {
  const state = demoState()
  const project = state.workspaces[0]
  project.sprints = [
    { id: 'sprint-2', start: '2026-12-21', end: '2026-12-22' },
    { id: 'sprint-1', start: '2026-12-15', end: '2026-12-19' },
    { id: 'legacy', start: '2026-12-19', end: '2026-12-21' },
  ]
  const tasks = structuredClone(project.tasks)
  prepareState(state)
  assert.deepEqual(project.sprints.map(({ id, start, end }) => [id, start, end]), [
    ['sprint-2', '2026-12-23', '2026-12-24'],
    ['sprint-1', '2026-12-15', '2026-12-19'],
    ['legacy', '2026-12-20', '2026-12-22'],
  ])
  assert.deepEqual(project.tasks, tasks)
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
  const sprint = create('2026-12-20')
  assert.equal(sprint.start, '2026-12-20')
  assert.equal(sprint.status, 'planned')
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
