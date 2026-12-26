export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const TIME_ZONES = [...new Set(['America/Toronto', 'UTC', ...Intl.supportedValuesOf('timeZone')])];
export class InputError extends Error {}

export const DAY = 86_400_000;
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) && isoDate(stamp) === value;
}

export function isoDate(stamp) {
  return new Date(stamp).toISOString().slice(0, 10);
}

export function normalizeClass(item) {
  const { day, course_code, start_time, end_time, room = '' } = item ?? {};
  if (!DAYS.includes(day) || typeof course_code !== 'string' || !course_code.trim() ||
      course_code.length > 100 || typeof room !== 'string' || room.length > 150) {
    throw new InputError('Check the course name, room and day of each class.');
  }
  if (typeof start_time !== 'string' || typeof end_time !== 'string' ||
      !clock.test(start_time) || !clock.test(end_time) || start_time >= end_time) {
    throw new InputError('Each class must end after it starts on the same day.');
  }
  return { day, course_code: course_code.trim(), start_time, end_time, room: room.trim() };
}

export function validateSemester({ schedule, termStart, termEnd, breaks = [], timeZone = 'America/Toronto' } = {}) {
  if (!Array.isArray(schedule) || !schedule.length || schedule.length > 100) {
    throw new InputError('Include between 1 and 100 weekly classes.');
  }
  if (!validDate(termStart) || !validDate(termEnd) || termStart > termEnd ||
      Date.parse(termEnd) - Date.parse(termStart) > 366 * DAY) {
    throw new InputError('Check your semester dates. Choose a range of up to one year.');
  }
  if (!Array.isArray(breaks) || breaks.some(b => !validDate(b?.start) || !validDate(b.end) ||
      b.start > b.end || b.start < termStart || b.end > termEnd)) {
    throw new InputError('Each break must start and end within the semester, in date order.');
  }
  if (!TIME_ZONES.includes(timeZone)) {
    throw new InputError('Choose a valid time zone.');
  }

  const classes = schedule.map(normalizeClass);
  if (new Set(classes.map(item => JSON.stringify(item))).size !== classes.length) {
    throw new InputError('Remove the duplicate class before exporting.');
  }
  return { classes, termStart, termEnd, breaks, timeZone };
}
