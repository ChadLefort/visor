import { expect, test } from 'bun:test';

import {
  factText,
  factWants,
  FRAME_UPKEEP_FACT_CASES,
  FRAME_UPKEEP_PART_CASES,
  FRAME_UPKEEP_TEXT_CASES,
  FRAME_VACUUM_OPTION_CASES,
  FRAME_VACUUM_SHOWN_OPTIONS_CASES,
  FRAME_VACUUM_STATUS_CASES,
  hoursSpan,
  lengthText,
  partDue,
  partText,
  shownVacuumOptions,
  totalText,
  vacuumOptionLabel,
  vacuumStatus,
} from './frame-vacuum-text';

test("says what a vacuum is doing, and its battery unless it's stuck", () => {
  for (const { state, battery, shows } of FRAME_VACUUM_STATUS_CASES) {
    expect({ state, battery, shows: vacuumStatus(state, battery) }).toEqual({
      state,
      battery,
      shows,
    });
  }
});

test('names its options as people say them, and leaves out custom ones not in use', () => {
  for (const [option, shows] of FRAME_VACUUM_OPTION_CASES) {
    expect({ option, shows: vacuumOptionLabel(option) }).toEqual({ option, shows });
  }

  for (const { options, current, shows } of FRAME_VACUUM_SHOWN_OPTIONS_CASES) {
    expect({ current, shows: shownVacuumOptions(options, current) }).toEqual({
      current,
      shows: [...shows],
    });
  }
});

test('a part says what it has left, or that it is due', () => {
  for (const { part, due, shows } of FRAME_UPKEEP_PART_CASES) {
    expect({ part, due: partDue(part), shows: partText(part) }).toEqual({ part, due, shows });
  }
});

test('dock facts read as fitted or fine, and want doing when not', () => {
  for (const { shows, wants, ...fact } of FRAME_UPKEEP_FACT_CASES) {
    expect({ fact, shows: factText(fact), wants: factWants(fact) }).toEqual({ fact, shows, wants });
  }
});

test('lengths, totals and quiet hours read the way the design writes them', () => {
  for (const [minutes, shows] of FRAME_UPKEEP_TEXT_CASES.length) {
    expect({ minutes, shows: lengthText(minutes) }).toEqual({ minutes, shows });
  }

  for (const { value, unit, shows } of FRAME_UPKEEP_TEXT_CASES.total) {
    expect({ value, shows: totalText(value, unit) }).toEqual({ value, shows });
  }

  for (const { from, to, shows } of FRAME_UPKEEP_TEXT_CASES.span) {
    expect(hoursSpan(from, to)).toBe(shows);
  }
});
