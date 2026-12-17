const jobs = new Map()
const draftKey = (id, actorId) => `dsc-material-draft:${actorId}:${id}`

function recoveredDraft(key) {
  try { return JSON.parse(sessionStorage.getItem(key)) } catch { return null }
}

function persist(job) {
  try {
    if (job.pending) sessionStorage.setItem(job.key, JSON.stringify(job.pending))
    else sessionStorage.removeItem(job.key)
    job.recoverable = true
  } catch {
    job.recoverable = false
  }
}

function disposeIdle(job) {
  if (!job.listeners.size && !job.pending && !job.inflight) jobs.delete(job.key)
}

function getJob(doc, actorId, request) {
  const key = draftKey(doc.id, actorId)
  let job = jobs.get(key)
  if (!job) {
    job = {
      key, id: doc.id, projectId: doc.project_id, request, revision: doc.revision, content: doc.content,
      pending: recoveredDraft(key), listeners: new Set(), recoverable: true, conflict: false,
      status: doc.content === null ? 'Пока без изменений' : '✓ Сохранено',
    }
    jobs.set(key, job)
  }
  return job
}

function report(job, status, retry = false) {
  job.status = status
  job.retry = retry
  for (const listener of job.listeners) listener(status, retry)
}

function flush(job, keepalive = false) {
  clearTimeout(job.timer)
  if (job.inflight) return job.inflight
  if (!job.pending) return Promise.resolve(true)
  report(job, 'Сохраняем…')
  job.inflight = (async () => {
    try {
      while (job.pending) {
        const draft = job.pending
        const result = await job.request('save', { id: job.id, revision: draft.revision, content: draft.content }, keepalive)
        job.revision = result.revision
        job.content = draft.content
        if (job.pending === draft) job.pending = null
        else job.pending.revision = result.revision
        persist(job)
      }
      report(job, '✓ Сохранено')
      return true
    } catch (error) {
      job.conflict = error.status === 409
      report(job, error.status === 409 ? 'Конфликт версий' : 'Не удалось сохранить', true)
      return false
    } finally {
      job.inflight = null
      disposeIdle(job)
    }
  })()
  return job.inflight
}

export function editorStorage(doc, actorId, request, panel, signal, editable) {
  const job = getJob(doc, actorId, request)
  const status = panel.querySelector('.editor-status')
  const retry = panel.querySelector('.editor-retry')
  const listener = (message, canRetry) => {
    status.textContent = message
    retry.hidden = !canRetry || !editable
  }
  job.listeners.add(listener)
  listener(job.status, job.retry)
  if (editable && job.pending && !job.inflight) void flush(job)
  retry.addEventListener('click', async () => {
    if (job.conflict) {
      if (!window.confirm('Сохранить ваш черновик поверх версии на сервере?')) return
      try {
        const latest = await request('get', { id: doc.id })
        if (!job.pending) return
        job.pending.revision = latest.revision
        persist(job)
        job.conflict = false
      } catch {
        return listener('Не удалось получить версию с сервера', true)
      }
    }
    await flush(job)
  }, { signal })
  signal.addEventListener('abort', () => {
    job.listeners.delete(listener)
    disposeIdle(job)
  }, { once: true })
  return {
    value: job.pending?.content ?? job.content,
    queue(content, delay = 220) {
      if (!editable) return
      const previous = job.pending?.content ?? job.content
      if (JSON.stringify(content) === JSON.stringify(previous)) return
      job.pending = { revision: job.pending?.revision ?? job.revision, content }
      persist(job)
      clearTimeout(job.timer)
      report(job, 'Сохраняем…')
      if (delay) job.timer = setTimeout(() => flush(job), delay)
      else void flush(job)
    },
    flush: () => editable && !job.conflict ? flush(job) : Promise.resolve(!job.pending),
    report: listener,
  }
}

export function flushProjectMaterials(projectId) {
  return Promise.all([...jobs.values()].filter(job => job.projectId === projectId && job.pending && !job.conflict).map(job => flush(job)))
}

export function flushMaterial(id, actorId) {
  const job = jobs.get(draftKey(id, actorId))
  return job ? flush(job) : Promise.resolve(true)
}

export async function recoverProjectDrafts(docs, actorId, request) {
  const pending = docs.filter(doc => recoveredDraft(draftKey(doc.id, actorId)))
  if (!pending.length) return false
  const results = await Promise.all(pending.map(doc => {
    const job = getJob(doc, actorId, request)
    return job.conflict ? false : flush(job)
  }))
  return results.some(Boolean)
}

export function discardMaterial(id, actorId) {
  const key = draftKey(id, actorId)
  const job = jobs.get(key)
  if (job) {
    clearTimeout(job.timer)
    job.pending = null
    job.conflict = false
  }
  try { sessionStorage.removeItem(key) } catch { /* unavailable */ }
}

window.addEventListener('pagehide', () => {
  for (const job of jobs.values()) if (job.pending && !job.conflict) void flush(job, true)
})
window.addEventListener('beforeunload', event => {
  if (![...jobs.values()].some(job => job.pending && !job.recoverable)) return
  event.preventDefault()
  event.returnValue = true
})
