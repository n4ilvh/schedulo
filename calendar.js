import { createHash, randomUUID } from 'node:crypto';

import { DAY, DAYS, InputError, isoDate, validateSemester } from './public/schedule.js';

export function buildEvents(draft) {
  const { classes, termStart, termEnd, breaks, timeZone } = validateSemester(draft);
  // Work with UTC day numbers for date arithmetic only. Google applies the campus
  // time zone to wall-clock times, including weeks when the UTC offset changes.
  const first = Date.parse(termStart);
  const firstWeekday = (new Date(first).getUTCDay() + 6) % 7;
  return classes.map(({ day, course_code, start_time, end_time, room }) => {
    const offset = (DAYS.indexOf(day) - firstWeekday + 7) % 7;
    const dates = [];
    const excluded = [];
    for (let t = first + offset * DAY; t <= Date.parse(termEnd); t += 7 * DAY) {
      const date = isoDate(t);
      if (breaks.some(b => date >= b.start && date <= b.end)) {
        if (dates.length) excluded.push(date.replaceAll('-', '') + 'T' + start_time.replace(':', '') + '00');
      } else {
        dates.push(date);
      }
    }
    if (!dates.length) throw new InputError(`No ${day} classes for ${course_code} fit these dates and breaks.`);

    // COUNT includes excluded weeks. Unlike UTC UNTIL, it includes late classes on the last day.
    const recurrence = [`RRULE:FREQ=WEEKLY;COUNT=${dates.length + excluded.length}`];
    if (excluded.length) recurrence.push(`EXDATE;TZID=${timeZone}:${excluded.join(',')}`);
    const at = time => ({ dateTime: `${dates[0]}T${time}:00`, timeZone });
    return {
      summary: course_code, location: room, description: 'Added by Schedulo',
      start: at(start_time), end: at(end_time), recurrence,
    };
  });
}

// A retry of an interrupted export uses the same Google event IDs.
export function eventId(batch, event) {
  return createHash('sha256').update(JSON.stringify([batch, event])).digest('hex');
}

function escapeText(text) {
  return text.replace(/[\\,;]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
}

function fold(line) {
  let output = '';
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) {
      output += '\r\n ';
      bytes = 1;
    }
    output += char;
    bytes += size;
  }
  return output;
}

export function calendarFile(events) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const date = value => `TZID=${value.timeZone}:${value.dateTime.replace(/[-:]/g, '')}`;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Schedulo//Timetable//EN',
    ...events.flatMap(event => [
      'BEGIN:VEVENT', `UID:${randomUUID()}@schedulo`, `DTSTAMP:${stamp}`,
      `SUMMARY:${escapeText(event.summary)}`, `LOCATION:${escapeText(event.location)}`,
      `DTSTART;${date(event.start)}`, `DTEND;${date(event.end)}`,
      ...event.recurrence, 'END:VEVENT',
    ]),
    'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
