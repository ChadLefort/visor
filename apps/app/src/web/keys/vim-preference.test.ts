import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';
import { memoryStorage } from '@visor/testing/memory-storage.fixture';

import { preferences } from '~/web/preferences/store';

import { followVimPreference, setVimMode, setVimPreference } from './vim-preference';

memoryStorage();

afterEach(() => {
  mock.restore();
  setVimMode(false);
});

it('follows the server, and hands it Vim mode when it has no choice yet', () => {
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ enabled: true }));

  followVimPreference(true);
  expect(preferences.getState().vim).toBe(true);
  expect(fetch).not.toHaveBeenCalled();

  followVimPreference(undefined);
  expect(String(fetch.mock.calls[0]?.[0])).toEndWith('/api/vim');
  expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ enabled: true }));

  followVimPreference(false);
  expect(preferences.getState().vim).toBe(false);
});

// Each save waits until the test answers it, so answers can come in any order. `answer` resolves
// once Visor has read the reply, so what it does with it has happened by then.
const pendingSaves = (count: number) => {
  const answers: ((response: Response) => void)[] = [];
  const fetch = spyOn(globalThis, 'fetch');

  for (let index = 0; index < count; index++)
    fetch.mockReturnValueOnce(new Promise<Response>((resolve) => answers.push(resolve)));

  return async (index: number, response: Response) => {
    answers[index]?.(response);
    await eventually(() => response.bodyUsed, { message: `Save ${index} was never read.` });
  };
};

const saved = (enabled: boolean) => Response.json({ enabled });
const failed = () => Response.json({ error: 'Storage is unavailable.' }, { status: 500 });
const vim = () => preferences.getState().vim;

it('turns Vim mode on at once and goes back to the server’s choice when that save fails', async () => {
  followVimPreference(false);

  const answer = pendingSaves(1);

  setVimPreference(true);
  expect(vim()).toBe(true);

  await answer(0, failed());
  expect(vim()).toBe(false);
});

it('an earlier save failing leaves the latest choice alone', async () => {
  followVimPreference(false);

  const answer = pendingSaves(3);

  setVimPreference(true);
  setVimPreference(false);
  setVimPreference(true);
  // The first toggle's save fails while the latest is still going: the server's choice is off, but
  // the owner's latest is on.
  await answer(0, failed());
  expect(vim()).toBe(true);
  await answer(1, saved(false));
  expect(vim()).toBe(true);
});

it('a save answered after a later one doesn’t change what the server confirmed', async () => {
  followVimPreference(false);

  const answer = pendingSaves(4);

  setVimPreference(true);
  setVimPreference(false);
  setVimPreference(true);
  await answer(2, saved(true));
  await answer(1, saved(false));
  await answer(0, failed());
  expect(vim()).toBe(true);

  // A failed save goes back to the server's choice, which is the latest one it confirmed: on.
  setVimPreference(false);
  await answer(3, failed());
  expect(vim()).toBe(true);
});

it('when every save fails, the device goes back to what the server confirmed', async () => {
  followVimPreference(false);

  const answer = pendingSaves(3);

  setVimPreference(true);
  setVimPreference(false);
  await answer(0, failed());
  await answer(1, failed());
  expect(vim()).toBe(false);

  setVimPreference(true);
  await answer(2, failed());
  expect(vim()).toBe(false);
});
