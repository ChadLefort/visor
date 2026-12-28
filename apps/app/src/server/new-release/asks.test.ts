import { expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LATEST_RELEASE_API } from '@visor/shared/site';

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

    const asked = fetched.mock.calls.filter(
      ([input]) => new Request(input).url === LATEST_RELEASE_API,
    );

    expect(asked).toHaveLength(0);
  } finally {
    fetched.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});

test('a new release reaches the dashboard by itself, asked for once Visor is up', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-new-release-'));
  const up = Promise.withResolvers<void>();
  const told = Promise.withResolvers<void>();
  let asked = 0;

  const download = async () => {
    asked++;

    return Response.json({ tag_name: 'v0.2.0', draft: false, prerelease: false });
  };

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    modelOptions: createFixtureModels().options,
    releases: {
      version: '0.1.0',
      installed: { command: (version) => `brew upgrade to ${version}` },
      after: up.promise,
      download: Object.assign(download, { preconnect: fetch.preconnect }),
    },
  });

  try {
    expect((await app.sharedDashboard.read()).newRelease).toBeUndefined();
    expect(asked).toBe(0);

    app.sharedDashboard.watch(() => {
      if (app.newRelease.current()) told.resolve();
    });
    up.resolve();
    await told.promise;

    expect((await app.sharedDashboard.read()).newRelease).toMatchObject({
      title: 'Version 0.2.0 is out',
      command: 'brew upgrade to 0.2.0',
    });
    expect(asked).toBe(1);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
