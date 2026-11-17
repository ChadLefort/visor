import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createSettingsRepository } from '@/server/settings/repository';

import { createApiHandler } from './api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

test("a skill's slash-only switch needs a session, and writes the skill's own file", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-skills-api-'));
  const file = join(root, 'skills', 'docs-cli', 'SKILL.md');

  await mkdir(join(root, 'skills', 'docs-cli'), { recursive: true });
  await writeFile(file, '---\nname: docs-cli\ndescription: Use it.\n---\n\n# docs-cli\n');

  const config = loadConfig({ VISOR_DATABASE: join(root, 'profile', 'state.sqlite') });
  const owner = await createAuthFixture(config.origin);
  const settings = await createSettingsRepository(owner.store);
  const initial = await settings.read();

  await settings.update({
    revision: initial.revision,
    settings: { ...initial.settings, skillsRoot: join(root, 'skills') },
  });

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    settings,
  });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(root, { recursive: true, force: true });
  });

  const send = (body: object, cookie?: string) =>
    api.fetch(
      new Request(`${config.origin}/api/capabilities/skill-slash-only`, {
        method: 'POST',
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    );

  const signedIn = await api.fetch(
    new Request(`${config.origin}/api/auth/sign-in/username`, {
      method: 'POST',
      headers: { Host: new URL(config.origin).host, Origin: config.origin },
      body: JSON.stringify(owner.credentials),
    }),
  );

  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];
  const change = { name: 'docs-cli', slashOnly: true };

  expect((await send(change)).status).toBe(401);
  expect(await readFile(file, 'utf8')).not.toContain('disable-model-invocation');

  const changed = await send(change, cookie);

  expect(changed.status).toBe(200);
  expect((await changed.json()).skills).toMatchObject([{ name: 'docs-cli', manualOnly: true }]);
  expect(await readFile(file, 'utf8')).toContain('disable-model-invocation: true');

  expect((await send({ name: 'missing', slashOnly: true }, cookie)).status).toBe(404);
  expect((await send({ name: 'docs-cli' }, cookie)).status).toBe(400);
});
