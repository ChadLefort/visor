import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '@visor/ui/api';

import { putSettings, settingsConflict, settingsOptions } from './data';
import { settingsFixture } from './fixtures.test-utils';

const { settings } = settingsFixture;

afterEach(() => mock.restore());

it('reads cancellable settings and saves only the full versioned PUT contract with same-origin cookies', async () => {
  const saved = { ...settingsFixture, revision: 5 };

  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(settingsFixture))
    .mockResolvedValueOnce(Response.json(saved));

  const client = new QueryClient();

  expect(await client.query(settingsOptions)).toEqual(settingsFixture);
  client.clear();
  expect(await putSettings({ revision: 4, settings })).toEqual(saved);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenNthCalledWith(
    1,
    '/api/settings',
    expect.objectContaining({ credentials: 'same-origin', signal: expect.any(AbortSignal) }),
  );
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    '/api/settings',
    expect.objectContaining({
      method: 'PUT',
      credentials: 'same-origin',
      body: JSON.stringify({ revision: 4, settings }),
    }),
  );
});

it('rejects invalid or unknown writes before fetching and keeps foundation CAS errors identifiable', async () => {
  const fetch = spyOn(globalThis, 'fetch');
  const withSecret = { ...settings, password: 'fixture-only' };

  await expect(putSettings({ revision: 4, settings: withSecret })).rejects.toThrow(
    'Check the settings fields',
  );
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(
    Response.json({ error: 'Reload your settings', code: 'settings-conflict' }, { status: 400 }),
  );

  let failure: unknown;

  try {
    await putSettings({ revision: 4, settings });
  } catch (error) {
    failure = error;
  }

  expect(settingsConflict(failure)).toBe(true);
  expect(settingsConflict(new ApiError('Conflict', 409))).toBe(true);
  expect(settingsConflict(new ApiError('Invalid field', 400))).toBe(false);
  expect(settingsConflict(new ApiError('Settings changed. Reload before saving.', 400))).toBe(
    false,
  );
});

it('does not trust a successful but malformed saved snapshot', async () => {
  spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({ ...settingsFixture, settings: { ...settings, token: 'fixture-only' } }),
  );

  await expect(putSettings({ revision: 4, settings })).rejects.toThrow('unexpected response');
});
