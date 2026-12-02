import { expect, it } from 'bun:test';

import { BUNDLE_ID } from '@visor/shared/desktop-runtime';

import { createDesk, DESK_IDLE_MS, hostDesk } from './desk';
import type { DeskTool } from './desk';

const ASN = 'ASN:0x0-0x2175173:';

const appInfo = (bundle: string) => `[ NULL ]  ${ASN} (in front)
    bundleID="${bundle}"
    bundle path=[ NULL ]
`;

const hid = (idleMs: number) => `+-o IOHIDSystem  <class IOHIDSystem>
  |   "HIDIdleTime" = ${BigInt(idleMs) * 1_000_000n}
`;

const mac = (front: { bundle: string; idleMs: number } | undefined) => {
  const asked: string[] = [];

  const run: DeskTool = async ([command, verb]) => {
    asked.push(`${command} ${verb}`);

    if (!front) return undefined;

    if (verb === 'front') return `${ASN}\n`;

    if (verb === 'info') return appInfo(front.bundle);

    return hid(front.idleMs);
  };

  return { run, asked };
};

it('counts the owner at the desk only with Visor or Rex in front and recent input', async () => {
  const seen = async (bundle: string, idleMs: number) => createDesk(mac({ bundle, idleMs }).run)();

  expect(await seen(BUNDLE_ID, 30_000)).toBe('Visor');
  expect(await seen('com.superlogical.rex', 1000)).toBe('Rex');
  expect(await seen(BUNDLE_ID, DESK_IDLE_MS + 1000)).toBeUndefined();
  expect(await seen('com.superlogical.rex', DESK_IDLE_MS)).toBeUndefined();
  expect(await seen('com.google.Chrome', 1000)).toBeUndefined();
});

it('reads idle time only when Visor or Rex is in front', async () => {
  const other = mac({ bundle: 'com.apple.Safari', idleMs: 0 });

  await createDesk(other.run)();

  expect(other.asked).toEqual(['/usr/bin/lsappinfo front', '/usr/bin/lsappinfo info']);
});

it('counts the owner away when the tools fail or print nothing it can read', async () => {
  expect(await createDesk(mac(undefined).run)()).toBeUndefined();
  expect(await createDesk(async () => '')()).toBeUndefined();
  expect(await createDesk(async () => 'garbled')()).toBeUndefined();
  expect(
    await createDesk(async () => {
      throw new Error('spawn failed');
    })(),
  ).toBeUndefined();
});

it('looks again only after a few seconds, so a burst of notices shares one look', async () => {
  let now = 0;
  let idleMs = 1000;
  let looks = 0;

  const desk = createDesk(
    async ([, verb]) => {
      if (verb === 'front') looks += 1;

      return verb === 'front' ? ASN : verb === 'info' ? appInfo(BUNDLE_ID) : hid(idleMs);
    },
    () => now,
  );

  expect(await Promise.all([desk(), desk()])).toEqual(['Visor', 'Visor']);
  idleMs = DESK_IDLE_MS * 2;
  expect(await desk()).toBe('Visor');
  now = 5000;
  expect(await desk()).toBeUndefined();
  expect(looks).toBe(2);
});

it('never counts the owner at the desk off a Mac', async () => {
  expect(await hostDesk('linux')()).toBeUndefined();
  expect(await hostDesk('win32')()).toBeUndefined();
});
