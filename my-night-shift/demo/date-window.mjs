export function dateWindow(date, days) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(days) || days <= 0) throw new TypeError('invalid date window');
  const end = new Date(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(end.getTime()) || end.toISOString().slice(0, 10) !== date) throw new TypeError('invalid calendar date');
  const start = new Date(end.getTime() - (days - 1) * 86400000);
  return { start: start.toISOString().slice(0, 10), end: date };
}
