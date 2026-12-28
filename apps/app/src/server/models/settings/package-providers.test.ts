import { afterEach, expect, it, vi } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bundledProviders, loadProviders } from './package-providers';
import { writeSlowPackage } from './slow-package.fixture';

const directories: string[] = [];

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const bundledIds = async () => (await bundledProviders()).map((provider) => provider.id);

const providerIds = async (agentDir: string) =>
  (await loadProviders(agentDir)).map((provider) => provider.id);

const piPackage = async (root: string, name: string, source: string) => {
  const directory = join(root, name);

  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, 'package.json'),
    JSON.stringify({ name, type: 'module', pi: { extensions: ['./index.ts'] } }),
  );
  await writeFile(join(directory, 'index.ts'), source);

  return directory;
};

it('loads only the Pi packages that register a provider, and hands over what they register', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  directories.push(agentDir);

  const provider = await piPackage(
    agentDir,
    'subscription',
    `export default (pi) => {
      pi.registerProvider({ id: 'subscription', name: 'Subscription', models: [] });
      pi.registerCommand('subscription-status', { handler: async () => {} });
    };`,
  );

  const other = await piPackage(
    agentDir,
    'statusline',
    `throw new Error('statusline ran in the backend');`,
  );

  await writeFile(
    join(agentDir, 'settings.json'),
    JSON.stringify({ packages: [provider, 42, other] }),
  );

  expect(await providerIds(agentDir)).toEqual([...(await bundledIds()), 'subscription']);
});

it('leaves out a package provider Visor ships its own copy of', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  directories.push(agentDir);

  const claudeCode = await piPackage(
    agentDir,
    'pi-claude-code',
    `export default (pi) => {
      pi.registerProvider({ id: 'claude-code', name: 'Claude Code', models: [] });
    };`,
  );

  await writeFile(join(agentDir, 'settings.json'), JSON.stringify({ packages: [claudeCode] }));

  expect(await providerIds(agentDir)).toEqual(await bundledIds());
});

it('loads the provider a package adds once Pi lists it, without a restart', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  directories.push(agentDir);

  expect(await providerIds(agentDir)).toEqual(await bundledIds());

  const provider = await piPackage(
    agentDir,
    'subscription',
    `export default (pi) => {
      pi.registerProvider({ id: 'subscription', name: 'Subscription', models: [] });
    };`,
  );

  await writeFile(join(agentDir, 'settings.json'), JSON.stringify({ packages: [provider] }));

  expect(await providerIds(agentDir)).toEqual([...(await bundledIds()), 'subscription']);
});

it('says once a provider that took too long has loaded, and then has it ready', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  directories.push(agentDir);

  const slow = await writeSlowPackage(agentDir);
  const late = Promise.withResolvers<void>();

  vi.useFakeTimers();

  const loading = loadProviders(agentDir, late.resolve);

  await slow.started;
  vi.advanceTimersByTime(5000);
  expect((await loading).map((provider) => provider.id)).toEqual(await bundledIds());

  slow.finish();
  await late.promise;
  expect(await providerIds(agentDir)).toEqual([...(await bundledIds()), 'subscription']);
});

it('keeps a provider still loading while Pi is partway through writing its settings', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  directories.push(agentDir);

  const slow = await writeSlowPackage(agentDir);
  const late = Promise.withResolvers<void>();

  vi.useFakeTimers();

  const loading = loadProviders(agentDir, late.resolve);

  await slow.started;
  vi.advanceTimersByTime(5000);
  await loading;

  await writeFile(join(agentDir, 'settings.json'), '{"packages": [');

  const meanwhile = providerIds(agentDir);

  slow.finish();
  expect(await meanwhile).toEqual([...(await bundledIds()), 'subscription']);
  await late.promise;
});
