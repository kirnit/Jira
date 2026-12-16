import test from 'node:test'
import assert from 'node:assert/strict'
import * as flow from '../src/flow.js'

const { applyFlowAction } = flow

const today = new Date('2026-12-17T12:00:00Z')

function fixture() {
  const task = { id: 't1', name: 'Проверить форму', assigneeId: 'member', status: 'todo', dependencies: [] }
  const sprint = { id: 's1', name: 'Подготовка', status: 'active', start: '2026-12-14', end: '2026-12-20' }
  const project = {
    id: 'p1', name: 'Воркшоп', department: 'PR', status: 'active', leadId: 'lead',
    memberIds: ['lead', 'member'], tasks: [{ ...task, sprintId: sprint.id }], sprints: [sprint],
  }
  return {
    users: [
      { id: 'lead', name: 'Иван', department: 'PR', role: 'department-head' },
      { id: 'member', name: 'Катя', department: 'PR', role: 'member' },
      { id: 'other', name: 'Дарья', department: 'SMM', role: 'department-head' },
    ],
    workspaces: [project],
    clubTasks: [{ ...task, id: 'c1', department: 'PR' }],
    history: [],
  }
}

test('исполнитель двигает свою задачу между открытыми статусами, а завершает её лид', () => {
  const state = fixture()
  const move = (actor, status) => applyFlowAction(state, actor, {
    type: 'moveTask', workspaceId: 'p1', taskId: 't1', status,
  }, today)
  assert.equal(move('member', 'review').status, 'review')
  assert.equal(move('member', 'todo').status, 'todo')
  assert.throws(() => move('member', 'done'), /лид/i)
  assert.throws(() => move('other', 'doing'), /исполнитель/i)
  assert.equal(move('lead', 'done').status, 'done')
  assert.throws(() => move('member', 'doing'), /лид/i)
  assert.equal(state.history.length, 3)
})

test('хэд архивирует только завершённое поручение своего департамента', () => {
  const state = fixture()
  const archive = actor => applyFlowAction(state, actor, { type: 'archiveClubTask', taskId: 'c1' }, today)
  assert.throws(() => archive('lead'), /выполн/i)
  applyFlowAction(state, 'lead', { type: 'moveTask', taskId: 'c1', status: 'done' }, today)
  assert.throws(() => archive('other'), /хэд/i)
  assert.equal(archive('lead').archivedAt, today.toISOString())
})

test('при закрытии спринта после срока открытая задача возвращается в бэклог под тем же ID', () => {
  const state = fixture()
  const action = { type: 'finishSprint', workspaceId: 'p1', sprintId: 's1' }
  assert.throws(() => applyFlowAction(state, 'lead', action, today), /все задачи/i)
  applyFlowAction(state, 'lead', action, new Date('2026-12-21T12:00:00Z'))
  const project = state.workspaces[0]
  assert.equal(project.sprints[0].status, 'done')
  assert.equal(project.tasks[0].id, 't1')
  assert.equal(project.tasks[0].sprintId, null)
  assert.equal(project.tasks[0].assigneeId, 'member')
})

test('следующий спринт может начаться только после закрытия текущего', () => {
  const state = fixture()
  const project = state.workspaces[0]
  project.sprints.push({ id: 's2', name: 'Публикация', status: 'planned', start: '2026-12-21', end: '2026-12-27' })
  const start = { type: 'startSprint', workspaceId: 'p1', sprintId: 's2' }
  assert.throws(() => applyFlowAction(state, 'lead', start, today), /текущий/i)
  applyFlowAction(state, 'lead', { type: 'moveTask', workspaceId: 'p1', taskId: 't1', status: 'done' }, today)
  applyFlowAction(state, 'lead', { type: 'finishSprint', workspaceId: 'p1', sprintId: 's1' }, today)
  assert.equal(applyFlowAction(state, 'lead', start, today).status, 'active')
  assert.equal(project.tasks[0].sprintId, 's1')
})

test('создать первый спринт и изменить проект может только его лид', () => {
  const state = fixture()
  const project = state.workspaces[0]
  project.sprints = []
  project.tasks = []
  const firstSprint = {
    type: 'createSprint', workspaceId: 'p1', name: 'Подготовка', start: '2026-12-17', end: '2026-12-20',
  }
  assert.throws(() => applyFlowAction(state, 'member', firstSprint, today), /лид/i)
  assert.throws(() => applyFlowAction(state, 'other', firstSprint, today), /лид/i)
  assert.throws(() => applyFlowAction(state, 'member', {
    type: 'updateWorkspace', workspaceId: 'p1', department: 'PR', name: 'Новое название',
  }, today), /лид/i)
  assert.equal(applyFlowAction(state, 'lead', firstSprint, today).status, 'active')
  assert.equal(project.sprints.length, 1)
})

test('недавние задачи разделены по профилям и общий старый список им не приписывается', () => {
  const state = fixture()
  state.recent = [{ taskId: 'c1', workspaceId: null, at: today.toISOString() }]
  flow.rememberRecentTask(state, 'lead', { taskId: 'c1', workspaceId: null }, today)
  applyFlowAction(state, 'member', { type: 'moveTask', workspaceId: 'p1', taskId: 't1', status: 'doing' }, today)
  assert.deepEqual(flow.recentTasksFor(state, 'member', today).map(item => item.taskId), ['t1'])
  flow.rememberRecentTask(state, 'member', { taskId: 't1', workspaceId: 'p1' }, today)
  assert.deepEqual(flow.recentTasksFor(state, 'lead', today).map(item => item.taskId), ['c1'])
  assert.deepEqual(flow.recentTasksFor(state, 'member', today).map(item => item.taskId), ['t1'])
  assert.deepEqual(flow.recentTasksFor(state, 'other', today), [])
  assert.deepEqual(flow.recentTasksFor(state, 'lead', new Date('2026-12-25T12:00:00Z')), [])
})

test('лид переносит проект и передаёт роль, сохраняя задачи', () => {
  const state = fixture()
  const result = applyFlowAction(state, 'lead', {
    type: 'updateWorkspace', workspaceId: 'p1', name: 'Воркшоп по DS', description: 'Общий проект',
    department: 'General', leadId: 'member',
  }, today)
  assert.equal(result.leadId, 'member')
  assert.equal(result.department, 'General')
  assert.equal(result.tasks[0].id, 't1')
  assert.throws(() => applyFlowAction(state, 'lead', {
    type: 'updateWorkspace', workspaceId: 'p1', name: 'Другое название', description: '',
    department: 'PR', leadId: 'lead',
  }, today), /лиду проекта/i)
})
