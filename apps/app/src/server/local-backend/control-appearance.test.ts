import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import {
  type Appearance,
  BUILT_IN_THEMES,
  DEFAULT_APPEARANCE,
  MAX_CUSTOM_THEMES,
  type Theme,
} from '@visor/shared/appearance/themes';

import { connectBackend, startBackendControl } from './control';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

// Every custom theme the owner may make, so the reply is as large as an appearance gets.
const custom = Array.from({ length: MAX_CUSTOM_THEMES }, (_, index) => {
  const { scheme, syntax, palette } = BUILT_IN_THEMES[index % BUILT_IN_THEMES.length] as Theme;

  return {
    id: `custom-theme-${index}`,
    name: `Theme ${index}`.padEnd(40, '.'),
    scheme,
    syntax,
    palette,
  };
});

const fixture = async (appearance?: { choose?: (theme: string) => Promise<Appearance> }) => {
  const root = await realpath(await mkdtemp('/tmp/pba-'));
  const database = join(root, 'state.sqlite');
  let saved: Appearance = { theme: 'nord', custom };

  const control = await startBackendControl({
    root,
    database,
    origin: 'http://127.0.0.1:3141',
    assertOwner: async () => {},
    issueClaim: async () => ({ claim: 'fixture', expiresAt: Date.now() + 30_000 }),
    shutdown: async () => {},
    ...(appearance
      ? {
          appearance: {
            read: async () => saved,
            choose:
              appearance.choose ??
              (async (theme) => {
                saved = { ...saved, theme };

                return saved;
              }),
          },
        }
      : {}),
  });

  cleanup.push(async () => {
    await control.close();
    await rm(root, { recursive: true, force: true });
  });

  const client = await connectBackend({ root, database });

  if (!client) throw new Error('The fixture backend is not answering.');

  return { root, client };
};

it("reads the owner's appearance, custom themes and all, and chooses a theme", async () => {
  const { client } = await fixture({});

  expect(await client.appearance()).toEqual({ theme: 'nord', custom });
  expect(await client.chooseTheme('custom-theme-3')).toEqual({ theme: 'custom-theme-3', custom });
  expect((await client.appearance()).theme).toBe('custom-theme-3');
});

it('passes on a refusal, and checks the theme id and the appearance that comes back', async () => {
  const { root, client } = await fixture({
    choose: async (theme) => {
      if (theme === 'gone') throw new Error('Pick a theme there is.');

      return theme === 'broken' ? { theme: 'missing', custom: [] } : DEFAULT_APPEARANCE;
    },
  });

  await expect(client.chooseTheme('gone')).rejects.toThrow('Pick a theme there is.');
  await expect(client.chooseTheme('broken')).rejects.toThrow('invalid appearance');
  await expect(client.chooseTheme('x'.repeat(65))).rejects.toThrow('Pick a theme there is.');

  // Only choose-theme takes a theme; the plain read refuses one.
  const descriptor: { instanceId: string; token: string } = JSON.parse(
    await readFile(join(root, 'runtime/backend.json'), 'utf8'),
  );

  const response = await fetch('http://localhost/appearance', {
    unix: join(root, 'runtime', `${descriptor.instanceId.slice(0, 24)}.sock`),
    method: 'POST',
    headers: { authorization: `Bearer ${descriptor.token}` },
    body: JSON.stringify({
      ...descriptor,
      token: undefined,
      root,
      challenge: 'a'.repeat(64),
      theme: 'nord',
    }),
  });

  expect(response.status).toBe(400);
});

it('says so when this backend has no appearance to give', async () => {
  const { client } = await fixture();

  await expect(client.appearance()).rejects.toThrow('The appearance is unavailable.');
});
