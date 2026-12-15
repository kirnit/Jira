import test from 'node:test'
import assert from 'node:assert/strict'
import { applyAction, blockers, prepareState, teamFor, unassignedParticipants } from '../src/board.js'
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

test('участники меняют команды до закрепления, а организатор распределяет людей и запускает хакатон', () => {
  const state = demoState()
  const workspace = state.workspaces.find(item => item.id === 'data-jam')
  const act = (actor, type, fields) => applyAction(state, actor, { type, workspaceId: workspace.id, ...fields })
  assert.throws(() => act('alina', 'lockLineup'), /без команды/)
  assert.throws(() => act('max', 'startHackathon'), /организатору/)
  assert.equal(act('alina', 'toggleParticipation'), true)
  act('alina', 'joinHackathonTeam', { teamId: 'city-lab' })
  act('alina', 'joinHackathonTeam', { teamId: 'urban-data' })
  assert.equal(teamFor(workspace, 'alina').id, 'urban-data')
  assert.deepEqual(workspace.teams[1].memberIds, ['lera'])
  assert.equal(act('alina', 'toggleParticipation'), false)
  assert.equal(teamFor(workspace, 'alina'), undefined)
  assert.throws(() => act('max', 'assignHackathonTeam', { memberId: 'ivan', teamId: 'city-lab' }), /организатору/)
  act('alina', 'assignHackathonTeam', { memberId: 'ivan', teamId: 'city-lab' })
  assert.deepEqual(unassignedParticipants(workspace), [])
  act('alina', 'lockLineup')
  assert.throws(() => act('ivan', 'joinHackathonTeam', { teamId: 'urban-data' }), /закреплён/)
  act('alina', 'unlockLineup')
  act('ivan', 'joinHackathonTeam', { teamId: 'urban-data' })
  act('alina', 'startHackathon')
  assert.equal(workspace.lineupLocked, true)
  assert.throws(() => act('alina', 'unlockLineup'), /начался/)
  assert.throws(() => act('lera', 'toggleParticipation'), /закреплён/)
  assert.throws(() => act('max', 'completeWorkspace'), /организатору/)
  act('alina', 'completeWorkspace')
  assert.equal(workspace.status, 'done')
  assert.equal(teamFor(workspace, 'ivan').id, 'urban-data')
})

test('прежние отметки регистрации сохраняются как участие', () => {
  const state = prepareState({ workspaces: [{
    kind: 'hackathon', status: 'open', registrations: ['alina', 'ivan'], memberIds: ['alina', 'lera'],
  }] })
  const [hackathon] = state.workspaces
  assert.deepEqual(hackathon.participantIds, ['alina', 'ivan', 'lera'])
  assert.deepEqual(unassignedParticipants(hackathon), ['ivan'])
  assert.equal(hackathon.lineupLocked, false)
  assert.equal(prepareState(state).workspaces[0].teams.length, 1)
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
