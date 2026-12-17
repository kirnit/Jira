import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaterialsStore } from '../src/materials-api.js'
import { demoState } from '../src/demo.js'

const state = demoState()
const project = state.workspaces.find(item => item.id === 'club-analytics')
const note = text => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const client = (store, actor_id = 'alina', board = project) => (action, fields) => store({ action, actor_id, project: board, ...fields })

test('materials maintain their identity and content when moved, and duplicate independently', () => {
  const api = client(createMaterialsStore(':memory:'))
  const doc = api('create', { type: 'note', title: 'План', sprint_id: 'sprint-1' })
  const content = note('Исходный план')
  const saved = api('save', { id: doc.id, content, revision: doc.revision })
  const moved = api('move', { id: doc.id, sprint_id: 'sprint-0' })
  assert.equal(moved.id, doc.id)
  assert.equal(moved.sprint_id, 'sprint-0')
  assert.deepEqual(moved.content, content)
  const copy = api('duplicate', { id: doc.id })
  assert.notEqual(copy.id, doc.id)
  api('save', { id: copy.id, revision: copy.revision, content: note('Новая версия') })
  assert.deepEqual(api('get', { id: doc.id }).content, content)
  assert.throws(() => api('move', { id: doc.id, sprint_id: 'foreign-sprint' }), { status: 400 })
  assert.equal(api('save', { id: doc.id, content, revision: doc.revision }).revision, saved.revision)
  assert.throws(() => api('save', { id: doc.id, revision: doc.revision, content: note('Устаревший черновик') }), { status: 409 })
})

test('materials use project visibility and editing permissions and isolate project IDs', () => {
  const store = createMaterialsStore(':memory:')
  const doc = client(store)('create', { type: 'note', title: 'Документ' })
  const guest = client(store, 'ivan')
  assert.equal(guest('get', { id: doc.id }).title, 'Документ')
  assert.throws(() => guest('delete', { id: doc.id }), { status: 403 })
  assert.throws(() => client(store, 'alina', { ...project, status: 'done' })('rename', { id: doc.id, title: 'Новое' }), { status: 403 })
  const other = state.workspaces.find(item => item.id === 'ml-library')
  assert.throws(() => client(store, 'alina', other)('get', { id: doc.id }), { status: 404 })
  const general = state.workspaces.find(item => item.department === 'General')
  assert.throws(() => client(store, 'alina', general)('list'), { status: 403 })
})

test('legacy migration is idempotent and does not recreate a deleted import', () => {
  const api = client(createMaterialsStore(':memory:'))
  const legacy = { title: 'Старая заметка', type: 'note', content: note('Текст') }
  api('import', legacy)
  api('import', legacy)
  const [doc, duplicate] = api('list')
  assert.equal(doc.sprint_id, null)
  assert.equal(doc.created_by, null)
  assert.equal(duplicate, undefined)
  api('delete', { id: doc.id })
  api('import', legacy)
  assert.deepEqual(api('list'), [])
})
