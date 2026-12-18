const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' });

export const parseDate = (date) => new Date(`${date}T00:00:00Z`);
const dateKey = (date) => date.toISOString().split('T')[0];
const capitalize = (name) => name.charAt(0).toUpperCase() + name.slice(1);

export const monthName = (month) => capitalize(monthFormat.format(parseDate(`${month}-01`)));
export const dateLabel = (date) => fullDate.format(parseDate(date));
export const weekdayLabel = (date) => weekday.format(parseDate(date)).replace('.', '').toUpperCase();

export const MIN_MONTH = '0001-01';
export const MAX_MONTH = '9999-12';

export function shiftMonth(month, offset) {
  const date = parseDate(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return dateKey(date).slice(0, 7);
}

export function calendarDays(month) {
  const first = parseDate(`${month}-01`);
  const last = parseDate(`${month}-01`);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const offset = first.getUTCDay();
  const slots = Math.ceil((offset + last.getUTCDate()) / 7) * 7;

  return Array.from({ length: slots }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(1 - offset + index);
    return { key: dateKey(date), day: date.getUTCDate() };
  });
}
