import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { appIco } from './ico';
import { createThemeIcon } from './theme-icon';

const [GREEN, PURPLE, BLUE] = ['#4ec9b0', '#bd93f9', '#2f81f7'];

const inFolder = async (use: (folder: string) => Promise<void>) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-icons-'));

  try {
    await use(join(folder, 'icons'));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

test('draws each new color in the same file, and leaves it alone while the color stays', () =>
  inFolder(async (folder) => {
    const seen: { path: string; drawn: Buffer }[] = [];

    const icon = createThemeIcon({
      folder,
      report: (error) => expect.unreachable(String(error)),
      wear: async ({ app }) => {
        seen.push({ path: app, drawn: Buffer.from(await Bun.file(app).bytes()) });
      },
    });

    await icon.now(GREEN);
    await icon.now(GREEN);
    await Promise.all([icon.now(PURPLE), icon.now(BLUE)]);

    expect(new Set(seen.map(({ path }) => path)).size).toBe(1);
    expect(seen.map(({ drawn }) => drawn)).toEqual([GREEN, PURPLE, BLUE].map(appIco));
  }));

test('says that an icon is new only when the last start left another color', () =>
  inFolder(async (folder) => {
    const starts: boolean[] = [];

    for (const color of [GREEN, GREEN, PURPLE]) {
      const icon = createThemeIcon({
        folder,
        report: (error) => expect.unreachable(String(error)),
        wear: async (_, redrawn) => {
          starts.push(redrawn);
        },
      });

      await icon.now(color);
    }

    expect(starts).toEqual([true, false, true]);
  }));

test('says so when an icon could not be changed, and tries that color again', () =>
  inFolder(async (folder) => {
    const reported: unknown[] = [];
    let refuse = true;
    let worn = 0;

    const icon = createThemeIcon({
      folder,
      report: (error) => reported.push(error),
      wear: async () => {
        if (refuse) throw new Error('Windows refused');

        worn++;
      },
    });

    await icon.now(GREEN);
    refuse = false;
    await icon.now(GREEN);

    expect(reported).toEqual([new Error('Windows refused')]);
    expect(worn).toBe(1);
  }));
