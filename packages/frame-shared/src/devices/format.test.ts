import { expect, it } from 'bun:test';

import {
  agoText,
  clockText,
  dayNameText,
  dueInText,
  dueLabel,
  FRAME_DUE_CASES,
  FRAME_DURATION_CASES,
  FRAME_READING_CASES,
  FRAME_TIME_CASES,
  lastedText,
  momentText,
  readingText,
  sinceText,
  spanText,
  timeText,
  untilText,
  whenText,
} from './format';

it('says a reading to one decimal, with no space before ° or %, a space before other units', () => {
  for (const { state, unit, text } of FRAME_READING_CASES) {
    expect({ state, text: readingText(state, unit) }).toEqual({ state, text });
  }

  expect(readingText('unknown', 'W')).toBe('unknown W');
});

it('says when a todo is due, the short way and the long way', () => {
  for (const { due, overdue, today, label, long } of FRAME_DUE_CASES) {
    const noon = new Date(`${today}T12:00:00`).getTime();

    expect({
      due,
      label: dueLabel(due, overdue, noon),
      long: dueInText(due, overdue, noon),
    }).toEqual({ due, label, long });
  }
});

const SAYS = {
  clock: (at: Date) => clockText(at),
  time: timeText,
  when: whenText,
  since: sinceText,
  moment: (at: Date, now: Date) => momentText(at, now),
  today: (at: Date, now: Date) => momentText(at, now, true),
  span: (at: Date, _now: Date, end?: Date) => spanText(at, end),
  dayName: dayNameText,
};

it('says times and days the way the frame says them', () => {
  for (const { say, at, now, end, text } of FRAME_TIME_CASES) {
    const said = SAYS[say](new Date(at), new Date(now), end ? new Date(end) : undefined);

    expect({ say, at, text: said }).toEqual({ say, at, text });
  }
});

const DURATIONS = { until: untilText, lasted: lastedText, ago: agoText };

it('says how long the short way', () => {
  for (const { say, ms, text } of FRAME_DURATION_CASES) {
    expect({ say, ms, text: DURATIONS[say](ms) }).toEqual({ say, ms, text });
  }
});
