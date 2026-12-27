import { expect, readSettings, test } from './demo.fixture';

test('the backend refuses other hosts and cross-origin writes', async ({ request }) => {
  const foreignHost = await request.get('/api/dashboard', { headers: { host: 'visor.example' } });

  expect(foreignHost.status()).toBe(403);

  const before = await readSettings(request);

  const crossOrigin = await request.put('/api/settings', {
    headers: { origin: 'https://visor.example' },
    data: {
      revision: before.revision,
      settings: { ...before.settings, automaticRunsPaused: true },
    },
  });

  expect(crossOrigin.status()).toBe(403);
  expect((await readSettings(request)).settings.automaticRunsPaused).toBe(
    before.settings.automaticRunsPaused,
  );
});
