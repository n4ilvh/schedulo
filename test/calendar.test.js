import test from 'node:test';
import assert from 'node:assert/strict';
import { InputError } from '../public/schedule.js';
import { buildEvents, calendarFile, eventId } from '../calendar.js';
import { parseScan } from '../integrations.js';

const course = { day: 'Monday', course_code: 'COMP 2404', start_time: '20:30', end_time: '21:45', room: 'NN 231' };
const semester = { termStart: '2026-02-25', termEnd: '2026-03-23', schedule: [course] };

test('starts on the correct weekday and includes late classes on the last date across DST', () => {
  const [event] = buildEvents(semester);
  assert.deepEqual(event.start, { dateTime: '2026-03-02T20:30:00', timeZone: 'America/Toronto' });
  assert.equal(event.end.dateTime, '2026-03-02T21:45:00');
  assert.deepEqual(event.recurrence, ['RRULE:FREQ=WEEKLY;COUNT=4']);
});

test('skips the first week and merges overlapping breaks, including single days', () => {
  const [event] = buildEvents({ ...semester, timeZone: 'Europe/Paris', breaks: [
    { start: '2026-03-02', end: '2026-03-02' },
    { start: '2026-03-14', end: '2026-03-17' },
    { start: '2026-03-16', end: '2026-03-18' },
  ] });
  assert.equal(event.start.dateTime, '2026-03-09T20:30:00');
  assert.deepEqual(event.recurrence, ['RRULE:FREQ=WEEKLY;COUNT=3', 'EXDATE;TZID=Europe/Paris:20260316T203000']);
});

test('accepts Sunday and handles a semester ending on its first day', () => {
  const [event] = buildEvents({ termStart: '2026-11-01', termEnd: '2026-11-01', schedule: [{ ...course, day: 'Sunday' }] });
  assert.equal(event.start.dateTime, '2026-11-01T20:30:00');
  assert.deepEqual(event.recurrence, ['RRULE:FREQ=WEEKLY;COUNT=1']);
});

test('rejects impossible dates, empty recurrences, duplicates and invalid classes', () => {
  for (const invalid of [
    { termStart: '2026-02-30' }, { termEnd: '2026-01-01' }, { termEnd: '2026-02-26' },
    { timeZone: 'invalid' }, { schedule: [] }, { schedule: [course, course] },
    { breaks: [{ start: '2026-01-01', end: '2026-03-18' }] },
    { breaks: [{ start: semester.termStart, end: semester.termEnd }] },
    { breaks: [{ start: '2026-03-05', end: '2026-03-03' }] },
    ...[{ day: 'Other' }, { room: {} }, { course_code: ' ' }, { start_time: '25:00' },
      { end_time: course.start_time }].map(change => ({ schedule: [{ ...course, ...change }] })),
  ]) assert.throws(() => buildEvents({ ...semester, ...invalid }), InputError);
});

test('calendar files escape untrusted text and fold long UTF-8 lines', () => {
  const course_code = 'Lab; A, B\r\nEND:VEVENT' + '📅'.repeat(32);
  const file = calendarFile(buildEvents({ ...semester, schedule: [{ ...course, course_code }] }));
  assert.ok(file.includes('SUMMARY:Lab\\; A\\, B\\nEND:VEVENT'));
  assert.equal(file.match(/\r\nEND:VEVENT/g).length, 1);
  assert.ok(file.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  assert.ok(file.endsWith('END:VCALENDAR\r\n'));
});

test('IDs are stable on retry and distinct between exports', () => {
  const [event] = buildEvents(semester);
  assert.equal(eventId('a', event), eventId('a', { ...event }));
  assert.notEqual(eventId('a', event), eventId('b', event));
});

test('empty and malformed scan results give a useful error', () => {
  for (const text of ['', undefined, '[]', '{}', '[{"day":"Monday"}]']) assert.throws(() => parseScan(text), InputError);
  assert.deepEqual(parseScan(JSON.stringify([course])), [course]);
});
