import { expect, test } from 'bun:test';

import { memoryStorage } from '@visor/testing/memory-storage.fixture';

import { followViewPreference, setViewPreference, viewPreference } from './view-preferences';

const saved = memoryStorage();

test('a choice is saved, and what’s listening hears only its own until it stops', () => {
  let heard = 0;

  const stop = followViewPreference('wordWrap', () => {
    heard += 1;
  });

  setViewPreference('relativeNumbers', true);
  setViewPreference('wordWrap', true);
  expect(JSON.parse(saved.get('visor:editor:settings') ?? '').state).toMatchObject({
    wordWrap: true,
    relativeNumbers: true,
  });
  expect(viewPreference('wordWrap')).toBe(true);
  expect(heard).toBe(1);

  stop();
  setViewPreference('wordWrap', false);
  setViewPreference('relativeNumbers', false);
  expect(heard).toBe(1);
});

test('with storage blocked a choice still applies to this page', () => {
  Object.assign(globalThis, {
    localStorage: {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    },
  });

  setViewPreference('relativeNumbers', true);
  expect(viewPreference('relativeNumbers')).toBe(true);
  setViewPreference('relativeNumbers', false);
  expect(viewPreference('relativeNumbers')).toBe(false);
});
