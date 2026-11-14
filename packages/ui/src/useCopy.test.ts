import { afterEach, expect, it } from 'bun:test';

import { copyText } from './useCopy';

const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

const setClipboard = (clipboard?: Pick<Clipboard, 'writeText'>) =>
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });

afterEach(() => {
  if (original) Object.defineProperty(navigator, 'clipboard', original);
  else Reflect.deleteProperty(navigator, 'clipboard');
});

it('copies and says so, or says it could not where the clipboard is missing or refused', async () => {
  const writes: string[] = [];

  setClipboard({
    writeText: async (text) => {
      writes.push(text);
    },
  });
  expect(await copyText('pi fork')).toBe(true);
  expect(writes).toEqual(['pi fork']);

  setClipboard(undefined);
  expect(await copyText('pi fork')).toBe(false);

  setClipboard({
    writeText: async () => {
      throw new Error('Denied');
    },
  });
  expect(await copyText('pi fork')).toBe(false);
  expect(writes).toHaveLength(1);
});
