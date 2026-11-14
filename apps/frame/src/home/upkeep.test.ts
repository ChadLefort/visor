import { expect, test } from 'bun:test';

import { factText, factWants, hoursSpan, lengthText, partText, totalText } from './upkeep';

const part = { id: 'sensor.a', name: 'Main brush', kind: 'brush' as const };

test('a part says what it has left, or that it is due', () => {
  expect(partText({ ...part, hours: 212, percent: 71 })).toBe('212 h left');
  expect(partText({ ...part, hours: 3.94 })).toBe('3.9 h left');
  expect(partText({ ...part, percent: 43 })).toBe('43% left');
  expect(partText({ ...part, hours: 20, percent: 10 })).toBe('Replace soon');
  expect(partText({ ...part, kind: 'sensor', hours: 3.9, percent: 13 })).toBe('Clean soon');
  expect(partText({ ...part, hours: 0 })).toBe('Replace soon');
});

test('dock facts read as fitted or fine, and want doing when not', () => {
  const tank = { id: 'b', name: 'Water tank', on: true, problem: false };
  const shortage = { id: 'c', name: 'Water shortage', on: false, problem: true };

  expect([factText(tank), factWants(tank)]).toEqual(['Attached', false]);
  expect([factText({ ...tank, on: false }), factWants({ ...tank, on: false })]).toEqual([
    'Not attached',
    true,
  ]);
  expect([factText(shortage), factWants(shortage)]).toEqual(['Fine', false]);
  expect([factText({ ...shortage, on: true }), factWants({ ...shortage, on: true })]).toEqual([
    'Check it',
    true,
  ]);
});

test('lengths, totals and quiet hours read the way the design writes them', () => {
  expect([lengthText(46), lengthText(92), lengthText(120)]).toEqual([
    '46 min',
    '1 h 32 min',
    '2 h',
  ]);
  expect(totalText(6240, 'm²')).toBe('6,240 m²');
  expect(hoursSpan('22:00', '08:00')).toBe('10:00 PM to 8:00 AM');
  expect(hoursSpan('00:30', '12:00')).toBe('12:30 AM to 12:00 PM');
});
