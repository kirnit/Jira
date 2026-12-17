import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { control } from './editor-controls.js'

const marks = [
  ['bold', 'Полужирный', '<b>Б</b>', 'toggleBold'],
  ['italic', 'Курсив', '<i>К</i>', 'toggleItalic'],
  ['underline', 'Подчеркнуть', '<u>П</u>', 'toggleUnderline'],
  ['strike', 'Зачеркнуть', '<s>З</s>', 'toggleStrike'],
  ['code', 'Встроенный код', '&lt;/&gt;', 'toggleCode'],
]
const blocks = [
  ['bulletList', 'Маркированный список', 'bullet', 'toggleBulletList'],
  ['orderedList', 'Нумерованный список', 'ordered', 'toggleOrderedList'],
  ['taskList', 'Чек-лист', 'task', 'toggleTaskList'],
  ['blockquote', 'Цитата', 'quote', 'toggleBlockquote'],
  ['codeBlock', 'Блок кода', 'code', 'toggleCodeBlock'],
]
const commands = [...marks, ...blocks]

export function notesMarkup() {
  const controls = entries => entries.map(([action, label, icon]) => control(action, label, icon, 'aria-pressed="false"')).join('')
  return `<div class="editor-toolbar notes-toolbar" role="group" aria-label="Форматирование заметок">
    <select aria-label="Стиль абзаца" class="notes-style"><option value="0">Абзац</option><option value="1">Заголовок 1</option><option value="2">Заголовок 2</option><option value="3">Заголовок 3</option></select>
    <div class="editor-tools">${controls(marks)}</div>
    <div class="editor-tools">${controls(blocks)}${control('link', 'Ссылка', 'link', 'aria-expanded="false"')}</div>
  </div>
  <form class="notes-link-form" hidden>
    <label for="notes-link-url">Адрес ссылки</label>
    <input id="notes-link-url" name="url" type="text" inputmode="url" autocomplete="off" placeholder="https://…" required>
    <button class="button secondary" type="submit">Применить</button>
    <button class="button secondary" type="button" data-editor-action="unlink">Убрать ссылку</button>
    <button class="editor-button" type="button" data-editor-action="closeLink" aria-label="Закрыть настройки ссылки">×</button>
    <p class="notes-link-error" role="alert"></p>
  </form>
  <div class="notes-page"></div>`
}

export function mountNotes(panel, storage, signal, editable) {
  const toolbar = panel.querySelector('.notes-toolbar')
  const style = panel.querySelector('.notes-style')
  const linkForm = panel.querySelector('.notes-link-form')
  const linkToggle = toolbar.querySelector('[data-editor-action=link]')
  const urlInput = linkForm.querySelector('input')
  const linkError = linkForm.querySelector('.notes-link-error')
  const editor = new Editor({
    element: panel.querySelector('.notes-page'),
    editable,
    injectCSS: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, defaultProtocol: 'https' } }),
      TaskList,
      TaskItem.configure({ nested: true, a11y: { checkboxLabel: node => node.textContent || 'Пункт чек-листа' } }),
    ],
    content: storage.value ?? '',
    editorProps: { attributes: { role: 'textbox', 'aria-label': 'Заметки проекта', 'aria-multiline': 'true' } },
    onUpdate: ({ editor }) => storage.queue(editor.getJSON(), 220),
    onTransaction: ({ editor }) => updateToolbar(editor),
  })

  function updateToolbar(current) {
    for (const [action] of commands) {
      const button = toolbar.querySelector(`[data-editor-action="${action}"]`)
      button.setAttribute('aria-pressed', String(current.isActive(action)))
    }
    style.value = [1, 2, 3].find(level => current.isActive('heading', { level })) ?? 0
    linkToggle.classList.toggle('editor-active', current.isActive('link'))
  }
  function closeLink() {
    linkForm.hidden = true
    linkToggle.setAttribute('aria-expanded', 'false')
  }
  function setEditable(value) {
    if (editor.isEditable !== value) editor.setEditable(value, false)
    toolbar.inert = !value
    toolbar.hidden = !value
    panel.classList.toggle('notes-read-only', !value)
    if (!value) closeLink()
  }
  toolbar.addEventListener('mousedown', event => {
    if (event.target.closest('button')) event.preventDefault()
  }, { signal })
  toolbar.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.editorAction
    if (action === 'link') {
      if (!linkForm.hidden) {
        closeLink()
        editor.commands.focus()
        return
      }
      linkForm.hidden = false
      linkToggle.setAttribute('aria-expanded', 'true')
      linkError.textContent = ''
      urlInput.value = editor.getAttributes('link').href ?? ''
      urlInput.focus()
      return
    }
    const command = commands.find(([id]) => id === action)?.[3]
    if (command) editor.chain().focus()[command]().run()
  }, { signal })
  style.addEventListener('change', () => {
    const level = Number(style.value)
    const chain = editor.chain().focus()
    if (level) chain.setHeading({ level }).run()
    else chain.setParagraph().run()
  }, { signal })
  linkForm.addEventListener('submit', event => {
    event.preventDefault()
    let href
    try {
      const raw = urlInput.value.trim()
      if (!raw) throw new Error()
      const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`)
      if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) throw new Error()
      href = url.href
    } catch {
      linkError.textContent = 'Укажите ссылку с http://, https:// или mailto:.'
      return
    }
    const chain = editor.chain().focus().extendMarkRange('link')
    if (editor.state.selection.empty && !editor.isActive('link')) {
      chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
    } else chain.setLink({ href }).run()
    closeLink()
  }, { signal })
  linkForm.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.editorAction
    if (action !== 'unlink' && action !== 'closeLink') return
    if (action === 'unlink') editor.chain().focus().extendMarkRange('link').unsetLink().run()
    else editor.commands.focus()
    closeLink()
  }, { signal })
  linkForm.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    closeLink()
    editor.commands.focus()
  }, { signal })
  setEditable(editable)
  return { setEditable, destroy: () => { storage.flush(); editor.destroy() } }
}
