import { generalCategory, hackathonsCategory, labDepartment } from './board.js'

export const retiredDemoUserId = 'kirill'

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

function task(number, name, description, assigneeId, status, dueOffset, sprintId, dependencies = []) {
  return {
    id: 'task-' + number, number, name, description, assigneeId, status, sprintId, dependencies,
    due: dueOffset === null ? null : dateFromToday(dueOffset),
  }
}

function workspace(number, id, department, name, description, leadId, options) {
  return { number, id, kind: 'project', department, name, description, leadId, memberIds: [leadId], sprints: [], tasks: [], ...options }
}

export function demoState() {
  return {
    users,
    workspaces: [
      workspace(1, 'club-analytics', 'D&M', 'Аналитика клуба', 'Исследуем активность участников и собираем дашборд для команды клуба.', 'alina', {
        status: 'active',
        memberIds: ['alina', 'max', 'pavel', 'nina'],
        sprints: [
          { id: 'sprint-0', name: 'Спринт 0 · Планирование', start: dateFromToday(-18), end: dateFromToday(-5), responsibilities: {} },
          { id: 'sprint-1', name: 'Спринт 1 · Подготовка данных', start: dateFromToday(-4), end: dateFromToday(9), responsibilities: {
            alina: { role: 'Тимлид', area: 'Требования и метрики' },
            max: { role: 'Аналитик', area: 'Очистка данных' },
            nina: { role: 'Исследователь', area: 'Результаты опроса' },
          } },
          { id: 'sprint-2', name: 'Спринт 2 · Дашборд', start: dateFromToday(10), end: dateFromToday(23), responsibilities: {} },
        ],
        tasks: [
          task(6, 'Собрать список метрик', 'Согласовать показатели посещаемости и активности участников.', 'alina', 'todo', 3, 'sprint-1'),
          task(7, 'Подготовить черновик дашборда', 'Собрать первый экран с согласованными метриками.', 'pavel', 'todo', 9, null, ['task-6', 'task-4']),
          task(4, 'Очистить выгрузку посещаемости', 'Проверить пропуски и убрать дубликаты из выгрузки.', 'max', 'doing', 5, 'sprint-1'),
          task(5, 'Разобрать результаты опроса', 'Выделить основные темы в ответах участников.', 'nina', 'doing', 6, 'sprint-1'),
          task(2, 'Собрать исходные данные', 'Собрать выгрузки от департаментов за текущий семестр.', 'max', 'done', -2, 'sprint-1'),
          task(3, 'Описать структуру датасета', 'Добавить описания полей и типы значений.', 'alina', 'done', -1, null),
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
    ],
  }
}
