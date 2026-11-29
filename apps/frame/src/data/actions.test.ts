import { afterEach, expect, it } from 'bun:test';

import { confirmCall, runHomeCall } from './actions';
import { createStore } from './store';
import { leaveDashboard } from './visits';

const realFetch = globalThis.fetch;
const sent: unknown[] = [];

const answer = (...responses: Response[]) => {
  globalThis.fetch = Object.assign(
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(JSON.parse(typeof init?.body === 'string' ? init.body : ''));

      return responses.shift() ?? Response.json({ status: 'done' });
    },
    { preconnect: realFetch.preconnect },
  );
};

afterEach(() => {
  globalThis.fetch = realFetch;
  sent.length = 0;
});

const unlock = { entity: 'lock.front_door', service: 'unlock' } as const;

it('asks first when Visor answers confirm, then sends the call again with its token on yes', async () => {
  const store = createStore({ connection: { state: 'live' } });

  answer(
    Response.json({
      status: 'confirm',
      confirm: 'token-1',
      title: 'Unlock Front door?',
      body: 'Anyone can open it.',
      label: 'Unlock',
    }),
  );

  expect(await runHomeCall(unlock, 'Front door', store)).toBe(true);
  expect(store.get('confirm')).toMatchObject({
    title: 'Unlock Front door?',
    confirm: 'token-1',
    name: 'Front door',
  });

  await confirmCall(true, store);
  expect(store.get('confirm')).toBeUndefined();
  expect(sent).toEqual([unlock, { ...unlock, confirm: 'token-1' }]);
});

it('drops the question on no, sending nothing more', async () => {
  const store = createStore({ connection: { state: 'live' } });

  answer(
    Response.json({
      status: 'confirm',
      confirm: 't',
      title: 'Open Garage door?',
      body: 'b',
      label: 'Open',
    }),
  );
  await runHomeCall({ entity: 'cover.garage', service: 'open_cover' }, 'Garage door', store);
  await confirmCall(false, store);

  expect(store.get('confirm')).toBeUndefined();
  expect(sent).toHaveLength(1);
});

it('says what failed when Home Assistant refuses or Visor sends something else', async () => {
  const store = createStore({ connection: { state: 'live' } });

  answer(
    Response.json({ error: 'Unavailable' }, { status: 503 }),
    Response.json({ status: 'maybe' }),
  );

  expect(
    await runHomeCall({ entity: 'light.a', service: 'turn_on' }, 'Kitchen ceiling', store),
  ).toBe(false);
  expect(store.get('notice')?.text).toBe("Couldn't change Kitchen ceiling. It stays as it was.");
  expect(
    await runHomeCall({ entity: 'light.a', service: 'turn_on' }, 'Kitchen ceiling', store),
  ).toBe(false);
});

it('drops a question that arrives after the dashboard went back to photos', async () => {
  const store = createStore({ connection: { state: 'live' } });
  let answerNow: (response: Response) => void = () => undefined;

  globalThis.fetch = Object.assign(
    () =>
      new Promise<Response>((resolve) => {
        answerNow = resolve;
      }),
    { preconnect: realFetch.preconnect },
  );

  const pending = runHomeCall(unlock, 'Front door', store);

  leaveDashboard(store);
  answerNow(
    Response.json({
      status: 'confirm',
      confirm: 't',
      title: 'Unlock Front door?',
      body: 'b',
      label: 'Unlock',
    }),
  );

  expect(await pending).toBe(true);
  expect(store.get('confirm')).toBeUndefined();
});
