import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModelRuntime } from '@earendil-works/pi-coding-agent';

import { readSettingsModelCatalog } from './settings-catalog';
import type { SettingsModelCatalog } from './settings-catalog';

const directories: string[] = [];

afterEach(async () => {
  mock.restore();

  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const catalogWith = async (models: unknown) => {
  const home = await mkdtemp(join(tmpdir(), 'visor-model-config-'));

  directories.push(home);

  const agentDir = join(home, '.pi/agent');

  await mkdir(agentDir, { recursive: true });

  if (models !== undefined) await writeFile(join(agentDir, 'models.json'), JSON.stringify(models));

  return readSettingsModelCatalog({ agentDir });
};

it('lists known bundled and configured metadata without creating auth storage, executing commands, network, or leaking secrets', async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-model-metadata-'));

  directories.push(home);

  const agentDir = join(home, '.pi/agent');

  await mkdir(agentDir, { recursive: true });
  await writeFile(
    join(agentDir, 'models.json'),
    JSON.stringify({
      providers: {
        fixture: {
          api: 'openai-completions',
          baseUrl: 'https://private.invalid',
          apiKey: '!never-execute',
          headers: { Authorization: 'private-secret' },
          models: [{ id: 'custom', name: 'Custom fixture', contextWindow: 12_345 }],
        },
      },
    }),
  );
  await writeFile(join(agentDir, 'auth.json'), 'THIS MUST NEVER BE PARSED');

  const runtime = spyOn(ModelRuntime, 'create');
  const network = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));

  const catalog = await readSettingsModelCatalog({ agentDir });

  expect(catalog.models.length).toBeGreaterThan(100);
  expect(catalog.models.find((model) => model.provider === 'fixture')).toEqual({
    provider: 'fixture',
    id: 'custom',
    name: 'Custom fixture',
    contextWindow: 12_345,
    thinkingLevels: [],
  });
  expect(JSON.stringify(catalog)).not.toMatch(/private-secret|never-execute|private.invalid/);
  expect(runtime).toHaveBeenCalledWith(
    expect.objectContaining({
      modelsPath: null,
      credentials: expect.any(Object),
      modelsStore: expect.any(Object),
      refreshOnCreate: false,
      allowModelNetwork: false,
    }),
  );
  expect(network).not.toHaveBeenCalled();
});

it('keeps bundled thinking capabilities under configured display overrides without asserting credential availability', async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-model-overrides-'));

  directories.push(home);

  const agentDir = join(home, '.pi/agent');

  await mkdir(agentDir, { recursive: true });

  const options = { agentDir };
  const before = await readSettingsModelCatalog(options);
  const known = before.models.find((model) => model.thinkingLevels.includes('high'));

  if (!known) throw new Error('Missing bundled reasoning model fixture');

  await writeFile(
    join(agentDir, 'models.json'),
    JSON.stringify({
      providers: {
        [known.provider]: {
          models: [{ id: known.id, name: 'Personal display name' }],
          modelOverrides: {
            [known.id]: { contextWindow: 12_345 },
            'not-a-registered-fixture': { name: 'Must stay absent' },
          },
        },
      },
    }),
  );

  const after = await readSettingsModelCatalog(options);

  expect(
    after.models.find((model) => model.provider === known.provider && model.id === known.id),
  ).toEqual({ ...known, name: 'Personal display name', contextWindow: 12_345 });
  expect(after.models.some((model) => model.id === 'not-a-registered-fixture')).toBe(false);
});

it('changes known capabilities only from validated explicit metadata and leaves unknown custom capabilities unknown', async () => {
  const known = (await catalogWith(undefined)).models.find((model) =>
    model.thinkingLevels.includes('high'),
  );

  if (!known) throw new Error('Missing bundled reasoning model fixture');

  const find = (catalog: SettingsModelCatalog, provider = known.provider, id = known.id) =>
    catalog.models.find((model) => model.provider === provider && model.id === id);

  const display = await catalogWith({
    providers: { [known.provider]: { models: [{ id: known.id, name: 'Renamed' }] } },
  });

  expect(find(display)?.thinkingLevels).toEqual(known.thinkingLevels);

  const changed = await catalogWith({
    providers: { [known.provider]: { modelOverrides: { [known.id]: { reasoning: false } } } },
  });

  expect(find(changed)?.thinkingLevels).toEqual(['off']);

  const custom = await catalogWith({
    providers: { fixture: { models: [{ id: 'unknown', reasoning: true }] } },
  });

  expect(find(custom, 'fixture', 'unknown')?.thinkingLevels).toEqual([]);

  for (const patch of [
    { reasoning: 'yes' },
    { thinkingLevelMap: { turbo: 'high' } },
    { thinkingLevelMap: { high: 3 } },
  ]) {
    await expect(
      catalogWith({ providers: { [known.provider]: { models: [{ id: known.id, ...patch }] } } }),
    ).rejects.toThrow('capabilities are unavailable');
  }
});

it('rejects non-regular, linked and oversized configured catalogs through the bounded discovery reader', async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-model-file-policy-'));

  directories.push(home);

  const agentDir = join(home, '.pi/agent');

  await mkdir(agentDir, { recursive: true });

  const path = join(agentDir, 'models.json');
  const options = { agentDir };

  await symlink('/dev/null', path);
  await expect(readSettingsModelCatalog(options)).rejects.toThrow('Pi credentials are unavailable');
  await rm(path);
  execFileSync('/usr/bin/mkfifo', [path]);
  await expect(readSettingsModelCatalog(options)).rejects.toThrow('Pi credentials are unavailable');
  await rm(path);
  await writeFile(path, ' '.repeat(262_145));
  await expect(readSettingsModelCatalog(options)).rejects.toThrow('Pi credentials are unavailable');
});

it('rejects malformed configured metadata and excludes non-chat models without inventing capabilities', async () => {
  for (const input of [
    null,
    [],
    { providers: [] },
    { providers: { 'bad/provider': {} } },
    { providers: { fixture: { models: [{ id: '' }] } } },
  ]) {
    await expect(catalogWith(input)).rejects.toThrow('metadata is unavailable');
  }

  const bundled = (await catalogWith(undefined)).models;

  expect((await catalogWith({})).models).toEqual(bundled);

  const configured = await catalogWith({
    providers: {
      fixture: {
        models: [
          { id: 'image', type: 'image' },
          { id: 'chat', reasoning: true },
        ],
      },
    },
  });

  expect(configured.models.filter((model) => model.provider === 'fixture')).toEqual([
    { provider: 'fixture', id: 'chat', name: 'chat', contextWindow: null, thinkingLevels: [] },
  ]);
});
