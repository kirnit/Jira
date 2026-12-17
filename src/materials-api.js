import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { canViewProject } from './board.js'
import { demoState } from './demo.js'

const demoUsers = new Map(demoState().users.map(person => [person.id, person]))
const documentTypes = new Set(['canvas', 'note'])
const maxBodyBytes = 16 * 1024 * 1024

function check(condition, status, message) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

function validTitle(title) {
  check(typeof title === 'string' && title.trim().length > 0 && title.trim().length <= 120, 400, 'Укажите название от 1 до 120 символов.')
  return title.trim()
}

function validContent(type, content) {
  if (content === null) return null
  const valid = type === 'canvas' ? Array.isArray(content?.scene?.objects) : content?.type === 'doc' && Array.isArray(content.content)
  check(valid, 400, 'Неверный формат содержимого документа.')
  return JSON.stringify(content)
}

export function createMaterialsStore(filename) {
  const db = new DatabaseSync(filename)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS materials (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, sprint_id TEXT,
      type TEXT NOT NULL CHECK (type IN ('canvas', 'note')), title TEXT NOT NULL, content TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, created_by TEXT, updated_by TEXT,
      revision INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS materials_scope ON materials (project_id, sprint_id, type);
    CREATE TABLE IF NOT EXISTS materials_imports (id TEXT PRIMARY KEY);
  `)
  const list = db.prepare(`SELECT id, project_id, sprint_id, type, title, created_at, updated_at, created_by, updated_by, revision
    FROM materials WHERE project_id = ? ORDER BY updated_at DESC, title`)
  const select = db.prepare('SELECT * FROM materials WHERE project_id = ? AND id = ?')
  const insert = db.prepare(`INSERT INTO materials
    (id, project_id, sprint_id, type, title, content, created_at, updated_at, created_by, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  const importOnce = db.prepare('INSERT OR IGNORE INTO materials_imports (id) VALUES (?)')
  const updateContent = db.prepare(`UPDATE materials SET content = ?, updated_at = ?, updated_by = ?, revision = revision + 1
    WHERE project_id = ? AND id = ? AND revision = ?`)
  const updateMetadata = db.prepare('UPDATE materials SET title = ?, sprint_id = ?, updated_at = ?, updated_by = ? WHERE project_id = ? AND id = ?')
  const remove = db.prepare('DELETE FROM materials WHERE project_id = ? AND id = ?')
  function view(row) {
    return { ...row, content: row.content === null ? null : JSON.parse(row.content) }
  }
  return (input) => {
    const { project, actor_id: actorId, action, id } = input ?? {}
    const actor = demoUsers.get(actorId)
    // The kanban still uses a browser-owned demo snapshot and a switchable profile.
    // These are demo role rules. A deployed app must derive both from authenticated server state.
    check(actor && !actor.archived && typeof project?.id === 'string' && project.id.length <= 120 &&
      typeof project.department === 'string' && Array.isArray(project.memberIds) && Array.isArray(project.sprints),
    400, 'Не удалось определить проект или профиль.')
    const projectId = project.id
    const folders = input.folder?.id === project.department && Array.isArray(input.folder.memberIds) ? [input.folder] : []
    check(canViewProject({ folders }, actor, project), 403, 'У этого профиля нет доступа к проекту.')
    if (action === 'list') return list.all(projectId)
    const row = id ? select.get(projectId, id) : undefined
    if (action === 'get') {
      check(row, 404, 'Материал не найден.')
      return view(row)
    }
    check((action === 'import' || project.status === 'active') && project.memberIds.includes(actorId), 403, 'Изменять материалы может участник активного проекта.')
    const belongsToSprint = sprintId => sprintId === null || (typeof sprintId === 'string' && project.sprints.some(sprint => sprint.id === sprintId))
    const now = new Date().toISOString()
    if (action === 'create' || action === 'import') {
      check(documentTypes.has(input.type), 400, 'Выберите тип материала.')
      const sprintId = action === 'import' ? null : input.sprint_id ?? null
      check(belongsToSprint(sprintId), 400, 'Спринт не принадлежит этому проекту.')
      const title = validTitle(input.title)
      const content = validContent(input.type, action === 'import' ? input.content : null)
      const newId = action === 'import'
        ? 'legacy-' + createHash('sha256').update(JSON.stringify([projectId, input.type, content])).digest('hex')
        : randomUUID()
      if (action === 'import') {
        db.exec('BEGIN IMMEDIATE')
        try {
          if (importOnce.run(newId).changes) insert.run(newId, projectId, null, input.type, title, content, now, now, null, null)
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
        return { imported: true }
      }
      insert.run(newId, projectId, sprintId, input.type, title, content, now, now, actorId, actorId)
      return view(select.get(projectId, newId))
    }
    check(row, 404, 'Материал не найден.')
    if (action === 'save') {
      check(Number.isSafeInteger(input.revision) && input.revision >= 0, 400, 'Не удалось определить версию материала.')
      const content = validContent(row.type, input.content)
      // A retry after a dropped response must acknowledge an already committed save.
      if (row.content === content) return { revision: row.revision, updated_at: row.updated_at }
      const updated = updateContent.run(content, now, actorId, projectId, id, input.revision)
      check(updated.changes, 409, 'Документ изменился в другой вкладке.')
      return { revision: row.revision + 1, updated_at: now }
    }
    if (action === 'duplicate') {
      const newId = randomUUID()
      const title = row.title.slice(0, 112) + ' (копия)'
      insert.run(newId, projectId, row.sprint_id, row.type, title, row.content, now, now, actorId, actorId)
      return view(select.get(projectId, newId))
    }
    if (action === 'rename' || action === 'move') {
      const sprintId = action === 'move' ? input.sprint_id : row.sprint_id
      check(belongsToSprint(sprintId), 400, 'Спринт не принадлежит этому проекту.')
      const title = action === 'rename' ? validTitle(input.title) : row.title
      updateMetadata.run(title, sprintId, now, actorId, projectId, id)
      return view(select.get(projectId, id))
    }
    check(action === 'delete', 400, 'Неизвестное действие.')
    remove.run(projectId, id)
    return { deleted: true }
  }
}

export async function serveMaterials(request, response, store) {
  const send = (status, data) => response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  }).end(JSON.stringify(data))
  try {
    check(request.method === 'POST' && request.headers['content-type']?.split(';')[0] === 'application/json', 405, 'Используйте запрос JSON.')
    const chunks = []
    let size = 0
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length
      check(size <= maxBodyBytes, 413, 'Документ слишком велик для сохранения.')
      chunks.push(chunk)
    }
    let input
    try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {
      return send(400, { error: 'Неверный формат запроса.' })
    }
    send(200, store(input))
  } catch (error) {
    if (!error.status) console.error(error)
    send(error.status ?? 500, { error: error.status ? error.message : 'Хранилище материалов недоступно.' })
  }
}
