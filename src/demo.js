import { generalCategory, hackathonsCategory, labDepartment } from './board.js'

export const retiredDemoUserId = 'kirill'
export const showcaseProjectIds = ['pr-workshop', 'pr-digest', 'pr-recruitment']

const users = [
  { id: 'alina', name: 'Алина Морозова', department: 'D&M', inLab: true, tone: 'lavender' },
  { id: 'max', name: 'Максим Волков', department: 'D&M', tone: 'blue' },
  { id: 'lera', name: 'Валерия Ким', department: 'EVENTS', inLab: true, tone: 'peach' },
  { id: 'ivan', name: 'Иван Орлов', department: 'PR', tone: 'mint' },
  { id: 'daria', name: 'Дарья Соколова', department: 'SMM', inLab: true, tone: 'lavender' },
  { id: 'pavel', name: 'Павел Власов', department: 'D&M', tone: 'mint' },
  { id: 'nina', name: 'Нина Белова', department: 'D&M', inLab: true, tone: 'peach' },
  { id: 'sonya', name: 'Софья Лебедева', department: 'EVENTS', tone: 'lavender' },
  { id: 'misha', name: 'Михаил Денисов', department: 'EVENTS', tone: 'mint' },
  { id: 'katya', name: 'Екатерина Савина', department: 'PR', inLab: true, tone: 'blue' },
  { id: 'timur', name: 'Тимур Юсупов', department: 'PR', tone: 'peach' },
  { id: 'veronika', name: 'Вероника Зайцева', department: 'SMM', tone: 'blue' },
  { id: 'denis', name: 'Денис Егоров', department: 'SMM', tone: 'mint' },
  { id: 'olga', name: 'Ольга Романова', department: 'EVENTS', tone: 'peach' },
  { id: 'artem', name: 'Артём Степанов', department: 'PR', tone: 'blue' },
  { id: 'polina', name: 'Полина Кузнецова', department: 'SMM', tone: 'mint' },
]

function dateFromToday(offset) {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

function task(number, name, description, assigneeId, status, dueOffset, sprintId, track, dependencies = []) {
  return {
    id: 'task-' + number, number, name, description, assigneeId, status, sprintId, track, dependencies,
    due: dueOffset === null ? null : dateFromToday(dueOffset),
  }
}

function workspace(number, id, department, name, description, leadId, options) {
  return { number, id, kind: 'project', department, name, description, leadId, memberIds: [leadId], sprints: [], tasks: [], ...options }
}

function dateTime(offset) {
  return dateFromToday(offset) + 'T09:00:00Z'
}

function prProjects() {
  const makeSprint = (number, start, end, status) => ({
    id: 'workshop-sprint-' + number, name: 'Спринт ' + number,
    start: dateFromToday(start), end: dateFromToday(end), status, responsibilities: {},
  })
  const workshop = workspace(9, 'pr-workshop', 'PR', 'Воркшоп по DS', 'Анонс и материалы для воркшопа', 'katya', {
    status: 'active', createdAt: dateTime(-2), memberIds: ['katya', 'ivan', 'timur', 'artem'],
    sprints: [makeSprint(1, -24, -18, 'done'), makeSprint(2, -17, -11, 'done'), makeSprint(3, -10, -4, 'done'), makeSprint(4, -3, 3, 'active')],
    tasks: [
      task(1, 'Проверить форму', '', 'ivan', 'todo', 1, 'workshop-sprint-4'),
      task(2, 'Собрать дашборд', '', 'katya', 'doing', 1, 'workshop-sprint-4'),
      task(3, 'Согласовать анонс', '', 'timur', 'review', 2, 'workshop-sprint-4'),
      task(4, 'Собрать данные', '', 'artem', 'done', -1, 'workshop-sprint-4'),
      task(5, 'Подготовить раздаточные материалы', '', 'ivan', 'todo', null, null),
    ],
    history: [
      { id: 'workshop-progress', at: dateTime(0), actorId: 'katya', label: 'В работе', taskId: 'task-2' },
      { id: 'workshop-form', at: dateTime(-1), actorId: 'katya', label: 'Создана задача', taskId: 'task-1' },
    ],
  })
  return [
    workshop,
    workspace(10, 'pr-digest', 'PR', 'Клубный дайджест', 'Итоги месяца для участников клуба', 'ivan', {
      status: 'active', createdAt: dateTime(-7), memberIds: ['ivan', 'timur'],
      tasks: [task(1, 'Обновить ссылки', '', 'ivan', 'todo', 1, null), task(2, 'Сверить список участников', '', 'timur', 'doing', 2, null)],
    }),
    workspace(11, 'pr-recruitment', 'PR', 'Набор в клуб', 'Посты и форма для новых участников', 'timur', {
      status: 'done', createdAt: dateTime(-14), memberIds: ['timur', 'ivan'],
      tasks: [{ ...task(1, 'Подготовить анонс', '', 'ivan', 'done', -2, null), archivedAt: dateTime(-1) }],
      history: [{ id: 'recruitment-post', at: dateTime(-2), actorId: 'ivan', label: 'Выполнено', taskId: 'task-1' }],
    }),
  ]
}

export function demoState() {
  return {
    users,
    workspaces: [
      workspace(1, 'club-analytics', 'D&M', 'Аналитика клуба', 'Исследуем активность участников и собираем дашборд для команды клуба.', 'alina', {
        status: 'active',
        memberIds: ['alina', 'max', 'pavel', 'nina'],
        sprints: [
          { id: 'sprint-0', name: 'Спринт 0', start: dateFromToday(-11), end: dateFromToday(-5), status: 'done', responsibilities: {} },
          { id: 'sprint-1', name: 'Спринт 1', start: dateFromToday(-4), end: dateFromToday(2), status: 'active',
            goals: 'Данные — подготовить выгрузку посещаемости.\nОпрос — выделить главные темы.\nДашборд — согласовать метрики.',
            responsibilities: {
            alina: { role: 'Тимлид', area: 'Требования и метрики' },
            max: { role: 'Аналитик', area: 'Очистка данных' },
            nina: { role: 'Исследователь', area: 'Результаты опроса' },
          } },
          { id: 'sprint-2', name: 'Спринт 2', start: dateFromToday(3), end: dateFromToday(9), status: 'planned', responsibilities: {} },
        ],
        tasks: [
          task(6, 'Собрать список метрик', 'Согласовать показатели посещаемости и активности участников.', 'alina', 'todo', 2, 'sprint-1', 'Дашборд'),
          task(7, 'Подготовить черновик дашборда', 'Собрать первый экран с согласованными метриками.', 'pavel', 'todo', 9, 'sprint-2', 'Дашборд', ['task-6', 'task-4']),
          task(4, 'Очистить выгрузку посещаемости', 'Проверить пропуски и убрать дубликаты из выгрузки.', 'max', 'doing', 1, 'sprint-1', 'Данные'),
          task(5, 'Разобрать результаты опроса', 'Выделить основные темы в ответах участников.', 'nina', 'review', 2, 'sprint-1', 'Опрос'),
          task(2, 'Собрать исходные данные', 'Собрать выгрузки от департаментов за текущий семестр.', 'max', 'done', -6, 'sprint-0', 'Данные'),
          task(3, 'Описать структуру датасета', 'Добавить описания полей и типы значений.', 'alina', 'done', -1, null, 'Данные'),
        ],
      }),
      workspace(2, 'ml-library', 'D&M', 'ML-библиотека', 'Подборка учебных ноутбуков для участников клуба.', 'max', { status: 'active', memberIds: ['max', 'alina'] }),
      workspace(3, 'events', 'EVENTS', 'Открытые лекции', 'Планируем встречи с практиками и исследователями.', 'lera', { status: 'active' }),
      workspace(4, 'data-jam', hackathonsCategory, 'Data Jam', 'Решаем задачи на открытых городских данных.', 'alina', {
        status: 'active', memberIds: ['alina', 'max', 'lera', 'ivan'],
      }),
      workspace(5, 'ml-sprint', hackathonsCategory, 'ML Sprint', 'За выходные собираем модели для классификации текстов.', 'max', {
        status: 'active', memberIds: ['max', 'alina', 'lera', 'ivan'],
      }),
      workspace(6, 'club-challenge', hackathonsCategory, 'Club Challenge', 'Командный хакатон по анализу данных клуба.', 'lera', {
        status: 'done', memberIds: ['lera', 'ivan'],
      }),
      workspace(7, 'lab-experiments', labDepartment, 'Эксперименты DSC Lab', 'Проверяем идеи для клубных проектов.', 'alina', {
        status: 'active', memberIds: ['alina', 'lera'],
      }),
      workspace(8, 'club-showcase', generalCategory, 'День клуба', 'Готовим общую презентацию проектов и встречу участников.', 'lera', {
        status: 'active', memberIds: ['lera', 'ivan', 'daria', 'max'],
      }),
      ...prProjects(),
    ],
  }
}
