import { afterEach, expect, test } from 'bun:test';

import type { ViewTable } from '@visor/cli-shared/app/definition';
import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import type { View } from '@visor/cli-shared/app/view';
import { sharedViews } from '@visor/cli-shared/app/views';
import type { ToolsClient } from '@visor/cli-shared/features/tools/client';
import { portFixture, toolsFixture } from '@visor/cli-shared/features/tools/client.fixture';
import { icons } from '@visor/cli-shared/theme/icons';

const definition = { sections: [] };

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const PORTS = [portFixture(3000), portFixture(5173, { process: 'bun', checkout: 'portal-gun' })];

const PACKAGES = [
  { name: 'chalk', current: '5.6.0', type: 'dep' as const },
  {
    name: 'left-pad',
    current: '1.3.0',
    type: 'devDep' as const,
    outdated: { wanted: '1.4.0', latest: '2.0.0' },
  },
];

const openTools = async (
  client: Partial<ToolsClient> = {},
  initialView: View = { name: 'tools' },
  views: ViewTable = sharedViews,
) => {
  const answers = toolsFixture({ ports: PORTS, packages: PACKAGES, client });

  const page = await openShell({
    definition: { ...definition, views },
    initialView,
    tools: answers.tools,
  });

  cleanups.push(page.leave);

  return { ...page, ...answers };
};

test('lists what holds each port, and folds open to its command, process and folder', async () => {
  const page = await openTools();

  await page.sees('Ports in use  2');
  await page.sees('3000  node, login-path');
  await page.sees('Started 2h ago');
  await page.sees('5173  bun, portal-gun');
  expect(await page.frame()).not.toContain('serve-3000');
  await page.enter();
  await page.sees('serve-3000');
  await page.sees('Process 30000');
  await page.sees('/work/login-path/apps/web');
});

test('freeing a port asks first, starts on Cancel, and stops only that one', async () => {
  const page = await openTools();

  await page.sees('5173  bun');
  await page.press('j');
  await page.press('x');
  await page.sees('This stops bun in portal-gun, process 51730.');
  await page.enter();
  await page.gone('Free port 5173?');
  expect(page.freed).toEqual([]);

  await page.press('x');
  await page.sees('Free port 5173?');
  await page.press('y');
  await page.sees('Port 5173 is free');
  await page.gone('5173  bun');
  expect(page.freed).toEqual([5173]);
});

test('names the other ports that go with the process', async () => {
  const page = await openTools({
    ports: async () => [portFixture(3000, { pid: 7 }), portFixture(3001, { pid: 7 })],
  });

  await page.sees('3001  node');
  await page.press('x');
  await page.sees('It also uses');
  await page.press('n');
  await page.gone('It also uses');
});

test('a port that cannot be freed stays listed, with the reason', async () => {
  const page = await openTools({
    freePort: async () => ({ ok: false, error: 'It would not stop.' }),
  });

  await page.sees('3000  node');
  await page.press('x');
  await page.sees('Free port 3000?');
  await page.press('y');
  await page.sees('It would not stop.');
  await page.sees('3000  node');
});

test('says why the ports cannot be read', async () => {
  const page = await openTools({
    ports: async () => {
      throw new Error('lsof: command not found');
    },
  });

  await page.sees('lsof: command not found');
});

test('a fresh install asks first, shows how it goes, and says what went wrong', async () => {
  const cleaned = Promise.withResolvers<void>();
  let installs = 0;

  const page = await openTools({
    fresh: async (_folder, { onProgress } = {}) => {
      installs += 1;
      onProgress?.({ step: 'cleaning', log: 'Removed ./node_modules' });
      await cleaned.promise;

      return { ok: false, error: 'bun install failed' };
    },
  });

  await page.sees('3000  node');
  await page.click('Fresh install');
  await page.sees('Install everything again?');
  await page.enter();
  await page.gone('Install everything again?');
  expect(installs).toBe(0);

  await page.enter();
  await page.sees('Install everything again?');
  await page.press('y');
  await page.sees('Deleting old files');
  expect(installs).toBe(1);

  await page.enter();
  await page.sees('Install everything again?');
  await page.press('y');
  await page.sees('Fresh install has to finish first');
  expect(installs).toBe(1);

  cleaned.resolve();
  await page.sees('bun install failed');
  await page.sees('Removed ./node_modules');
});

test('visor upgrade opens on the packages, then what changed, then the version you confirm', async () => {
  const page = await openTools({}, { name: 'tools', open: 'upgrade' });

  await page.sees('1 behind');
  await page.sees('1.3.0 → 2.0.0');
  await page.enter();
  await page.sees('Pads faster.');
  await page.enter();
  await page.sees('Upgrade left-pad');
  await page.press('ESCAPE');
  await page.press('ESCAPE');
  await page.sees('Pads faster.');
  await page.click('Pick a version');
  await page.sees('Upgrade left-pad');
  await page.enter();
  await page.sees('Upgrade left-pad to 2.0.0?');
  expect(page.upgraded).toEqual([]);
  await page.press('y');
  await page.sees('Upgrade to left-pad 2.0.0 finished');
  expect(page.upgraded).toEqual(['left-pad@2.0.0']);
});

test('a failed upgrade keeps what the package manager said', async () => {
  const page = await openTools(
    { upgrade: async () => ({ ok: false, output: 'No matching version found.' }) },
    { name: 'tools', open: 'upgrade' },
  );

  await page.sees('1 behind');
  await page.enter();
  await page.sees('Pads faster.');
  await page.enter();
  await page.sees('Upgrade left-pad');
  await page.enter();
  await page.sees('Upgrade left-pad to 2.0.0?');
  await page.press('y');
  await page.sees('No matching version found.');
});

test("a build's own tools are on the page too, and open from it", async () => {
  const page = await openTools({}, undefined, {
    ...sharedViews,
    'ai-usage': {
      render: () => <text>Every test chamber passed</text>,
      section: 'tools',
      entry: { label: 'Check the test chambers', icon: icons.search, iconColor: 'primary' },
    },
  });

  await page.sees('3000  node');
  await page.click('Check the test chambers');
  await page.sees('Every test chamber passed');
});
