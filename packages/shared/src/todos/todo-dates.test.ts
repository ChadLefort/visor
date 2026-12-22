import { expect, it } from 'bun:test';

import { dueLabel, timeOfDay } from './todo-dates';

it("writes a repeat's time of day as the due chip writes its time", () => {
  for (const time of ['09:00', '14:30', '00:05']) {
    expect(dueLabel({ dueAt: `2099-07-14T${time}:00.000Z`, timeZone: 'UTC' })?.time).toBe(
      timeOfDay(time),
    );
  }
});
