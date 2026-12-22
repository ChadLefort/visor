import { expect, it } from 'bun:test';

import type { Pin } from '../home/pins';
import { rowChange } from './row-change';

const pins: Pin[] = [
  { kind: 'item', key: 'a' },
  { kind: 'project', path: '/repo' },
];

it('saves a row moved beside a pin as a place among the pins, pinning one that is not', () => {
  expect(rowChange(pins, 'a', { target: 'project:/repo', place: 'after' })).toEqual({
    kind: 'pin',
    place: { pin: pins[0], target: pins[1], place: 'after' },
  });
  expect(rowChange(pins, 'b', { target: 'a', place: 'before' })).toEqual({
    kind: 'pin',
    place: { pin: { kind: 'item', key: 'b' }, target: pins[0], place: 'before' },
  });
});

it('saves any other row in its section', () => {
  expect(rowChange(pins, 'b', { target: 'c', place: 'after' })).toEqual({
    kind: 'row',
    move: { key: 'b', target: 'c', place: 'after' },
  });
});
