import { expect, it } from 'bun:test';

import { createGuests } from './guests';

const guestsWith = (open: Parameters<typeof createGuests>[0]['open']) =>
  createGuests({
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
    follow: (_vm, { exited }) => exited.then(() => {}),
    needed: async () => false,
    pause: async () => {},
    changed: () => {},
    open,
  });

it('stops making a VM when Visor quits', async () => {
  const guests = guestsWith((_folder, { signal, onStep }) => {
    const { promise, reject } = Promise.withResolvers<never>();

    onStep('making');
    signal.addEventListener('abort', () => reject(signal.reason));

    return promise;
  });

  const making = guests.to('/work/shop', { wakes: true, makes: true });

  await Promise.all([expect(making).rejects.toThrow(), guests.close()]);
  expect(guests.stateOf('/work/shop')).toBeUndefined();
});

it('hangs up on a VM that was deleted, so the next one in its folder is asked instead', async () => {
  const closed: number[] = [];
  let opened = 0;

  const guests = guestsWith(async () => {
    const id = ++opened;
    const { promise: exited, resolve } = Promise.withResolvers<number>();

    return {
      request: async () => new Response(String(id)),
      exited,
      close: () => {
        if (!closed.includes(id)) closed.push(id);

        resolve(0);
      },
    };
  });

  const ask = async () => (await (await guests.to('/work/shop')).request('/')).text();

  expect(await ask()).toBe('1');
  guests.forget('/work/shop');
  expect(await ask()).toBe('2');
  expect(closed).toEqual([1]);

  await guests.close();
});
