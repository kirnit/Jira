import { labDepartment } from './board.js'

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

function workspace(number, id, kind, department, name, description, leadId, options) {
  return { number, id, kind, department, name, description, leadId, memberIds: [leadId], sprints: [], tasks: [], ...options }
}

function hackathon(number, id, name, description, leadId, status, start, end, teams, unassigned = []) {
  return {
    number, id, name, description, leadId, status, kind: 'hackathon', department: 'EVENTS',
    start: dateFromToday(start), end: dateFromToday(end),
    teams, participantIds: [...teams.flatMap(team => team.memberIds), ...unassigned], lineupLocked: status !== 'open',
  }
}

export function demoState() {
  return {
    users,
    workspaces: [
      workspace(1, 'club-analytics', 'project', 'D&M', 'Аналитика клуба', 'Исследуем активность участников и собираем дашборд для команды клуба.', 'alina', {
        status: 'active',
        memberIds: ['alina', 'max', 'pavel', 'nina'],
        sprints: [
          { id: 'sprint-1', name: 'Спринт 1 · Подготовка данных', start: dateFromToday(-4), end: dateFromToday(9), responsibilities: {
            alina: { role: 'Тимлид', area: 'Требования и метрики' },
            max: { role: 'Аналитик', area: 'Очистка данных' },
            nina: { role: 'Исследователь', area: 'Результаты опроса' },
          } },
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
      workspace(2, 'ml-library', 'project', 'D&M', 'ML-библиотека', 'Подборка учебных ноутбуков для участников клуба.', 'max', { status: 'active', memberIds: ['max', 'alina'] }),
      workspace(3, 'events', 'project', 'EVENTS', 'Открытые лекции', 'Планируем встречи с практиками и исследователями.', 'lera', { status: 'active' }),
      hackathon(4, 'data-jam', 'Data Jam', 'Решаем задачи на открытых городских данных.', 'alina', 'open', 8, 10, [
        { id: 'urban-data', name: 'Urban Data', memberIds: ['max'] },
        { id: 'city-lab', name: 'City Lab', memberIds: ['lera'] },
      ], ['ivan']),
      hackathon(5, 'ml-sprint', 'ML Sprint', 'За выходные собираем модели для классификации текстов.', 'max', 'running', -1, 1, [
        { id: 'tensor', name: 'Tensor', memberIds: ['alina', 'max'] },
        { id: 'baseline', name: 'Baseline', memberIds: ['lera', 'ivan'] },
      ]),
      hackathon(6, 'club-challenge', 'Club Challenge', 'Командный хакатон по анализу данных клуба.', 'lera', 'done', -19, -17, [
        { id: 'data-club', name: 'Data Club', memberIds: ['lera', 'ivan'] },
      ]),
      workspace(7, 'lab-experiments', 'project', labDepartment, 'Эксперименты DSC Lab', 'Проверяем идеи для клубных проектов.', 'alina', {
        status: 'active', memberIds: ['alina', 'lera'],
      }),
    ],
  }
}
