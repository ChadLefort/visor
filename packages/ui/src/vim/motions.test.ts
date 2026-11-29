import { expect, it } from 'bun:test';

import { createMotionReader } from './motions';

const PLAIN = { code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

const press = (read: ReturnType<typeof createMotionReader>, keys: string, at = 0) =>
  Array.from(keys).map((key, index) => read({ ...PLAIN, key, timeStamp: at + index * 10 }));

it('reads counts, doubled keys and control motions', () => {
  const read = createMotionReader();

  expect(press(read, 'j')).toEqual([{ motion: 'down' }]);
  expect(press(read, '12k')).toEqual(['pending', 'pending', { motion: 'up', count: 12 }]);
  expect(press(read, '42G')).toEqual(['pending', 'pending', { motion: 'last', count: 42 }]);
  expect(press(read, 'gg')).toEqual(['pending', { motion: 'first' }]);
  expect(press(read, 'zz')).toEqual(['pending', { motion: 'center' }]);
  expect(read({ ...PLAIN, key: 'd', ctrlKey: true, timeStamp: 0 })).toEqual({
    motion: 'half-down',
  });
});

it('resets counts and unfinished motions when focus or Vim mode changes', () => {
  const read = createMotionReader();

  expect(press(read, '5g')).toEqual(['pending', 'pending']);
  read.reset();
  expect(press(read, 'g')).toEqual(['pending']);
  expect(press(read, 'g')).toEqual([{ motion: 'first' }]);
  expect(press(read, 'j')).toEqual([{ motion: 'down' }]);
});

it('drops a count or half a pair when another key comes between', () => {
  const read = createMotionReader();

  expect(press(read, '5xj')).toEqual(['pending', undefined, { motion: 'down' }]);
  expect(press(read, 'gzg')).toEqual(['pending', 'pending', 'pending']);
  expect(press(read, '0')).toEqual([undefined]);
  expect([...press(read, 'g', 0), ...press(read, 'g', 5000)]).toEqual(['pending', 'pending']);
});
