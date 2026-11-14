import { afterAll, beforeAll, expect, test } from 'bun:test';

import { IDBFactory } from 'fake-indexeddb';

import { indexedDbStorage } from './indexeddb';

const real = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

beforeAll(() => {
  Object.defineProperty(globalThis, 'indexedDB', { value: new IDBFactory(), configurable: true });
});

afterAll(() => {
  if (real) Object.defineProperty(globalThis, 'indexedDB', real);
  else Reflect.deleteProperty(globalThis, 'indexedDB');
});

// What the store held before idb-keyval, written the way it wrote it.
const keepTheOldWay = (name: string, value: string) =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('visor-state', 1);

    request.onupgradeneeded = () => request.result.createObjectStore('state');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const transaction = request.result.transaction('state', 'readwrite');

      transaction.objectStore('state').put(value, name);
      transaction.oncomplete = () => {
        request.result.close();
        resolve();
      };
    };
  });

test('reads what was kept before under the names it has always had', async () => {
  await keepTheOldWay('visor:review:files', '{"state":{},"version":1}');

  expect(await indexedDbStorage.getItem('visor:review:files')).toBe('{"state":{},"version":1}');
  expect(await indexedDbStorage.getItem('visor:missing')).toBeNull();
});

// The stores kept here save and clear through it, so each has to land under its own name.
test('keeps a value under its name and forgets it again', async () => {
  await indexedDbStorage.setItem('visor:code:workspace', 'saved');
  expect(await indexedDbStorage.getItem('visor:code:workspace')).toBe('saved');
  expect(await indexedDbStorage.getItem('visor:review:state')).toBeNull();

  await indexedDbStorage.removeItem('visor:code:workspace');
  expect(await indexedDbStorage.getItem('visor:code:workspace')).toBeNull();
});

// As in some private windows: the store keeps nothing, and nothing throws.
test('without IndexedDB it keeps nothing and stays quiet', async () => {
  const fake = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

  Reflect.deleteProperty(globalThis, 'indexedDB');

  try {
    const { indexedDbStorage: bare } = (await import(
      `./indexeddb.ts?without=${Date.now()}`
    )) as typeof import('./indexeddb');

    await bare.setItem('visor:code:workspace', 'saved');
    expect(await bare.getItem('visor:code:workspace')).toBeNull();
    await bare.removeItem('visor:code:workspace');
  } finally {
    if (fake) Object.defineProperty(globalThis, 'indexedDB', fake);
  }
});
