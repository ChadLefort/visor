import { expect, it } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  BUILT_IN_THEMES,
  DEFAULT_APPEARANCE,
  MAX_CUSTOM_THEMES,
} from '@visor/shared/appearance/themes';
import type { Appearance } from '@visor/shared/appearance/themes';

import { startControlFixture } from './control.fixture';

const custom = Array.from({ length: MAX_CUSTOM_THEMES }, (_, index) => {
  const { scheme, syntax, palette } = BUILT_IN_THEMES[index % BUILT_IN_THEMES.length];

  return {
    id: `custom-theme-${index}`,
    name: `Theme ${index}`.padEnd(40, '.'),
    scheme,
    syntax,
    palette,
  };
});

const fixture = (choose?: (theme: string) => Promise<Appearance>) => {
  let saved: Appearance = { theme: 'nord', custom };

  return startControlFixture({
    appearance: {
      read: async () => saved,
      choose:
        choose ??
        (async (theme) => {
          saved = { ...saved, theme };

          return saved;
        }),
    },
  });
};

it("reads the owner's appearance, custom themes and all, and chooses a theme", async () => {
  const { client } = await fixture();

  expect(await client.appearance()).toEqual({ theme: 'nord', custom });
  expect(await client.chooseTheme('custom-theme-3')).toEqual({ theme: 'custom-theme-3', custom });
  expect((await client.appearance()).theme).toBe('custom-theme-3');
});

it('passes on a refusal, and checks the theme id and the appearance that comes back', async () => {
  const { root, client } = await fixture(async (theme) => {
    if (theme === 'gone') throw new Error('Pick a theme there is.');

    return theme === 'broken' ? { theme: 'missing', custom: [] } : DEFAULT_APPEARANCE;
  });

  await expect(client.chooseTheme('gone')).rejects.toThrow('Pick a theme there is.');
  await expect(client.chooseTheme('broken')).rejects.toThrow('invalid appearance');
  await expect(client.chooseTheme('x'.repeat(65))).rejects.toThrow('Pick a theme there is.');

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
