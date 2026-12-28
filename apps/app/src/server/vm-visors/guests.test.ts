import { expect, it } from 'bun:test';

import { createGuests } from './guests';

it('stops making a VM when Visor quits', async () => {
  const guests = createGuests({
    profile: '/profile',
    visor: {
      get: () => Promise.reject(new Error('unused')),
      held: async () => undefined,
      found: async () => {},
    },
    ports: () => Promise.reject(new Error('unused')),
    capabilities: async () => ({ status: 'missing' }),
    owner: { atConnect: async () => {}, skills: async () => ({ version: '1', files: [] }) },
    busy: async () => false,
    follow: async () => {},
    needed: async () => false,
    pause: async () => {},
    changed: () => {},
    open: (_folder, { signal, onStep }) => {
      const { promise, reject } = Promise.withResolvers<never>();

      onStep('making');
      signal.addEventListener('abort', () => reject(signal.reason));

      return promise;
    },
  });

  const making = guests.to('/work/shop', { wakes: true, makes: true });

  await Promise.all([expect(making).rejects.toThrow(), guests.close()]);
  expect(guests.stateOf('/work/shop')).toBeUndefined();
});
