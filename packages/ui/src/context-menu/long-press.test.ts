import { describe, expect, test } from 'bun:test';

import { createHold } from './long-press';

const setup = () => {
  const timers: (() => void)[] = [];
  const held: number[] = [];

  const hold = createHold(
    (touch) => held.push(touch.id),
    (run) => {
      const timer = timers.push(run) - 1;

      return () => {
        timers[timer] = () => {};
      };
    },
  );

  return { hold, held, fire: () => timers.at(-1)?.() };
};

describe('createHold', () => {
  test('a touch that stays put opens the menu once', () => {
    const { hold, held, fire } = setup();

    hold.down({ id: 1, x: 10, y: 10 });
    hold.move({ id: 1, x: 14, y: 13 });
    fire();

    expect(held).toEqual([1]);
    expect(hold.holding()).toBe(false);
  });

  test('a scroll or an early lift is not a hold', () => {
    const scrolled = setup();

    scrolled.hold.down({ id: 1, x: 10, y: 10 });
    scrolled.hold.move({ id: 1, x: 10, y: 40 });
    scrolled.fire();

    const lifted = setup();

    lifted.hold.down({ id: 2, x: 10, y: 10 });
    lifted.hold.end(2);
    lifted.fire();

    expect([...scrolled.held, ...lifted.held]).toEqual([]);
  });

  test('another finger leaves the held one alone', () => {
    const { hold, held, fire } = setup();

    hold.down({ id: 1, x: 10, y: 10 });
    hold.move({ id: 2, x: 90, y: 90 });
    hold.end(2);
    fire();

    expect(held).toEqual([1]);
  });
});
