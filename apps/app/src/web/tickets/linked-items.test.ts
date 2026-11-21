import { expect, test } from 'bun:test';

import { remoteItems } from '@visor/shared/priority';

import { remoteInstanceName } from './attention';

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

test('a linked chat waiting elsewhere stays waiting, but opens only on an instance linked here', () => {
  const linked = (url: string) => url === CAKE.url || url === 'https://studio.example.test';

  const [studio, elsewhere] = remoteItems([
    {
      instance: CAKE,
      items: [waitingOn('https://studio.example.test'), waitingOn('https://elsewhere.test')],
    },
  ]);

  if (!studio || !elsewhere) throw new Error('Both items should be listed.');

  // Both still wait on the owner and say where; only where opening goes differs.
  expect(elsewhere.remoteWaiting?.instance.url).toBe('https://elsewhere.test');
  expect(remoteInstanceName(studio, linked)).toBe('Somewhere');
  expect(remoteInstanceName(elsewhere, linked)).toBe('Cake');
  // Not knowing the link yet is the same as not linked.
  expect(remoteInstanceName(studio, () => false)).toBe('Cake');
});
