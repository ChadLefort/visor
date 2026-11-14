import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';

import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';

import { isOwnWrite, noteOwnWrite, readBaseline, writeBaseline } from './baselines';

const real = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

beforeAll(() => {
  Object.defineProperty(globalThis, 'indexedDB', { value: new IDBFactory(), configurable: true });
});

afterAll(() => {
  if (real) Object.defineProperty(globalThis, 'indexedDB', real);
  else Reflect.deleteProperty(globalThis, 'indexedDB');
});

test('a write the disk refused wins over older text there until a later write lands', async () => {
  await writeBaseline('a.ts', 'old');

  const put = spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });

  await writeBaseline('a.ts', 'new');
  put.mockRestore();
  expect(await readBaseline('a.ts')).toBe('new');

  await writeBaseline('a.ts', 'newer');
  expect(await readBaseline('a.ts')).toBe('newer');
});

test('a revision Visor wrote stays its own until another revision shows up', () => {
  noteOwnWrite('b.ts', { revision: 'r1', text: 'one' });

  // A split asks for the same revision twice.
  expect(isOwnWrite('b.ts', 'r1')).toBe(true);
  expect(isOwnWrite('b.ts', 'r1')).toBe(true);

  expect(isOwnWrite('b.ts', 'r2')).toBe(false);
  // An agent putting the old text back is news.
  expect(isOwnWrite('b.ts', 'r1')).toBe(false);
});
