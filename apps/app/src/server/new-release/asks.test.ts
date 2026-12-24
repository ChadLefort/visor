import { expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

test('a Visor a test or the demo opens asks GitHub for no release', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-new-release-'));
  const fetched = spyOn(globalThis, 'fetch');

  try {
    const app = await openFixtureApplication({
      config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
      modelOptions: createFixtureModels().options,
    });

    expect(await app.dashboard()).toBeDefined();
    await app.close();

    const asked = fetched.mock.calls.filter(([url]) => String(url).includes('api.github.com'));

    expect(asked).toHaveLength(0);
  } finally {
    fetched.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});
