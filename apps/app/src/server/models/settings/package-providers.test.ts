import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BUNDLED_PROVIDERS, loadPackageProviders } from './package-providers';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const piPackage = async (root: string, name: string, source: string) => {
  const folder = join(root, name);

  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, 'package.json'),
    JSON.stringify({ name, type: 'module', pi: { extensions: ['./index.ts'] } }),
  );
  await writeFile(join(folder, 'index.ts'), source);

  return folder;
};

it('loads only the Pi packages that register a provider, and hands over what they register', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  folders.push(agentDir);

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

  await writeFile(join(agentDir, 'settings.json'), JSON.stringify({ packages: [provider, other] }));

  const providers = await loadPackageProviders(agentDir);

  expect(providers.map((item) => item.id)).toEqual(['subscription']);
});

it('offers nothing when Pi has no packages', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  folders.push(agentDir);

  expect(await loadPackageProviders(agentDir)).toEqual([]);
});

it('leaves out a package provider Visor ships its own copy of', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  folders.push(agentDir);

  const claudeCode = await piPackage(
    agentDir,
    'pi-claude-code',
    `export default (pi) => {
      pi.registerProvider({ id: 'claude-code', name: 'Claude Code', models: [] });
    };`,
  );

  await writeFile(join(agentDir, 'settings.json'), JSON.stringify({ packages: [claudeCode] }));

  expect(await loadPackageProviders(agentDir)).toEqual([]);
  expect(BUNDLED_PROVIDERS.map((item) => item.id)).toEqual(['claude-code']);
});

it('loads the provider a package adds once Pi lists it, without a restart', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'pi-agent-'));

  folders.push(agentDir);

  expect(await loadPackageProviders(agentDir)).toEqual([]);

  // `pi install` installs the package, then lists it in Pi's settings.
  const provider = await piPackage(
    agentDir,
    'subscription',
    `export default (pi) => {
      pi.registerProvider({ id: 'subscription', name: 'Subscription', models: [] });
    };`,
  );

  await writeFile(join(agentDir, 'settings.json'), JSON.stringify({ packages: [provider] }));

  const providers = await loadPackageProviders(agentDir);

  expect(providers.map((item) => item.id)).toEqual(['subscription']);
});
