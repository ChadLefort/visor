import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';
import { memoryStorage } from '@visor/testing/memory-storage.fixture';
import { toastViews } from '@visor/ui/toasts/toast';

import { preferences } from '~/web/preferences/store';

import { followVimPreference, setVimPreference } from './vim-preference';

memoryStorage();

afterEach(() => {
  mock.restore();
  preferences.setState({ vim: false });
});

it('follows the server once it has a choice, without saving one back', () => {
  const fetch = spyOn(globalThis, 'fetch');

  followVimPreference(true);
  expect(preferences.getState().vim).toBe(true);

  followVimPreference(undefined);
  expect(preferences.getState().vim).toBe(true);

  followVimPreference(false);
  expect(preferences.getState().vim).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

const heldSaves = () => {
  const held: { enabled: boolean; answer: (response: Response) => void }[] = [];

  spyOn(globalThis, 'fetch').mockImplementation(
    ((_url: string, init: { body: string }) =>
      new Promise<Response>((answer) => {
        held.push({ ...(JSON.parse(init.body) as { enabled: boolean }), answer });
      })) as unknown as typeof fetch,
  );

  const sent = async (index: number) => {
    await eventually(() => held.length > index, { message: `Save ${index} was never sent.` });

    return held[index];
  };

  const answer = async (index: number, response: Response) => {
    (await sent(index))?.answer(response);
    await eventually(() => response.bodyUsed, { message: `Save ${index} was never read.` });
  };

  return { held, sent, answer };
};

const saved = (enabled: boolean) => Response.json({ enabled });
const failed = () => Response.json({ error: 'Storage is unavailable.' }, { status: 500 });
const vim = () => preferences.getState().vim;

it('turns Vim mode on at once, then goes back and says why when that save fails', async () => {
  followVimPreference(false);

  const { answer } = heldSaves();

  setVimPreference(true);
  expect(vim()).toBe(true);

  await answer(0, failed());
  await eventually(() => !vim(), { message: 'Vim stayed on.' });
  expect(Object.values(toastViews.getState())).toContainEqual(
    expect.objectContaining({
      title: "Couldn't turn on Vim mode",
      detail: 'Storage is unavailable.',
    }),
  );
});

it('sends quick toggles one after another, so the latest is stored last', async () => {
  followVimPreference(false);

  const { held, sent, answer } = heldSaves();

  setVimPreference(true);
  await sent(0);
  setVimPreference(false);
  setVimPreference(true);
  setVimPreference(false);
  expect(held).toHaveLength(1);

  await answer(0, saved(true));
  expect(await sent(1)).toMatchObject({ enabled: false });
  expect(vim()).toBe(false);
  await answer(1, saved(false));
  expect(held).toHaveLength(2);
  expect(vim()).toBe(false);
});

it('an earlier save failing leaves the latest choice alone', async () => {
  followVimPreference(false);

  const { sent, answer } = heldSaves();

  setVimPreference(true);
  await sent(0);
  setVimPreference(false);
  setVimPreference(true);
  await answer(0, failed());
  await sent(1);
  expect(vim()).toBe(true);
  await answer(1, saved(true));
  expect(vim()).toBe(true);
});
