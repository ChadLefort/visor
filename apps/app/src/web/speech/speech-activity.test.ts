import { expect, test } from 'bun:test';

import { speechActivity } from './speech-activity';

const ROOM = 0.1;
const VOICE = 0.55;

const feed = (levels: [level: number, seconds: number][]) => {
  const hear = speechActivity();
  let at = 0;

  return levels.flatMap(([level, seconds]) => {
    const heard = [];

    for (const end = at + seconds; at < end; at += 0.05) heard.push(hear(level, at));

    return [heard.at(-1)];
  });
};

test('a pause after speech ends the turn', () => {
  expect(
    feed([
      [ROOM, 1],
      [VOICE, 1],
      [ROOM, 0.5],
      [ROOM, 1],
    ]),
  ).toEqual(['waiting', 'speaking', 'speaking', 'ended']);
});

test("the room's noise and a click are not speech", () => {
  expect(
    feed([
      [ROOM, 3],
      [VOICE, 0.1],
      [ROOM, 3],
    ]),
  ).toEqual(['waiting', 'waiting', 'waiting']);
});

test('a steady louder room raises the bar', () => {
  expect(
    feed([
      [0.2, 2],
      [0.25, 2],
    ]),
  ).toEqual(['waiting', 'waiting']);
});

test('a long turn ends at its longest', () => {
  expect(
    feed([
      [ROOM, 1],
      [VOICE, 26],
    ]),
  ).toEqual(['waiting', 'ended']);
});

test('a long wait before speaking still gives the turn its whole length', () => {
  expect(
    feed([
      [ROOM, 30],
      [VOICE, 2],
      [ROOM, 1.5],
    ]),
  ).toEqual(['waiting', 'speaking', 'ended']);
});
