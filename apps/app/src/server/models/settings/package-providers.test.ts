import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bundledProviders, loadProviders } from './package-providers';

const directories: string[] = [];

afterEach(async () => {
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

  // Loading this one would throw, so it passing proves the backend never ran it.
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

it('offers only what Visor ships when Pi has no packages', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  directories.push(agentDir);

  expect(await providerIds(agentDir)).toEqual(await bundledIds());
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
