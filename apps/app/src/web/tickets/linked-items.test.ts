import { expect, test } from 'bun:test';

import { remoteItems } from './linked-items';

const CAKE = { url: 'https://cake.example.test', name: 'Cake' };

const waitingOn = (url: string) => ({
  key: 'chat-1',
  kind: 'chat' as const,
  summary: 'Ask Cake',
  status: 'waiting' as const,
  updatedAt: '2026-11-16T00:00:00.000Z',
  remoteWaiting: {
    instance: { url, name: 'Somewhere' },
    chat: { key: 'chat-2', summary: 'There' },
    kind: 'question' as const,
  },
});

test('a chat waiting on an instance that is not linked here opens on its own instance', () => {
  const linked = (url: string) => url === CAKE.url || url === 'https://studio.example.test';

  const [kept, dropped] = remoteItems(
    [
      {
        instance: CAKE,
        items: [waitingOn('https://studio.example.test'), waitingOn('https://elsewhere.test')],
      },
    ],
    linked,
  );

  expect(kept?.remoteWaiting?.instance.url).toBe('https://studio.example.test');
  expect(dropped?.remoteWaiting).toBeUndefined();
  expect(dropped?.instance).toEqual(CAKE);
});
