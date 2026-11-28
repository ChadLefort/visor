import { expect, it } from 'bun:test';

import { createLiveSessions, type LiveSession } from './live';

const session = (generation: string) => {
  const state = { closed: false };

  const live = {
    connection: { close: async () => void (state.closed = true) },
    generation,
  } as unknown as LiveSession;

  return { live, state };
};

it("closes a chat's server while its turn runs, not only one kept warm, and says once the chat has none", async () => {
  const closed: string[] = [];
  const sessions = createLiveSessions({ onClosed: (chat) => closed.push(chat) });
  const running = session(sessions.generation('1'));
  const warm = session(sessions.generation('2'));

  sessions.begin('1', running.live);
  sessions.begin('2', warm.live);
  await sessions.keep('2', warm.live);

  expect(closed).toEqual([]);

  await sessions.closeAll();

  expect([running.state.closed, warm.state.closed]).toEqual([true, true]);
  expect(closed.toSorted()).toEqual(['1', '2']);
  expect(sessions.take('2')).toBeUndefined();
});

it('keeps a server for the next turn, and closes one a sign-out passed instead of keeping it', async () => {
  const closed: string[] = [];
  const sessions = createLiveSessions({ onClosed: (chat) => closed.push(chat) });
  const first = session(sessions.generation('1'));

  sessions.begin('1', first.live);
  await sessions.keep('1', first.live);

  expect(sessions.take('1')).toBe(first.live);
  expect(closed).toEqual([]);

  // The turn's server failed, so the chat has none.
  await sessions.drop('1', first.live);

  expect(closed).toEqual(['1']);

  const stale = session(sessions.generation('1'));

  sessions.begin('1', stale.live);
  await sessions.close('1');
  await sessions.keep('1', stale.live);

  expect(stale.state.closed).toBe(true);
  expect(sessions.take('1')).toBeUndefined();
});
