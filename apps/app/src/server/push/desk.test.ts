import { expect, it } from 'bun:test';

import { AWAY, hostDesk } from './desk';

const DESK_IDLE_MS = 5 * 60_000;

const hid = (idleMs: number) => `+-o IOHIDSystem  <class IOHIDSystem>
  |   "HIDIdleTime" = ${BigInt(idleMs) * 1_000_000n}
`;

const REX_RUNNING = 'ASN:0x0-0x2175173-"Rex":\n';

const mac = ({ idleMs, rex }: { idleMs: number; rex: boolean }) => {
  const asked: string[] = [];

  const run = async ([command, ...rest]: readonly string[]) => {
    asked.push([command, ...rest].join(' '));

    if (command === '/usr/sbin/ioreg') return hid(idleMs);

    return rest.join(' ') === 'find bundleid=com.superlogical.rex' && rex ? REX_RUNNING : '';
  };

  return { run, asked };
};

it('counts the owner at a Mac with recent input, whatever is in front, and says whether Rex is open', async () => {
  const seen = async (idleMs: number, rex: boolean) =>
    hostDesk('darwin', mac({ idleMs, rex }).run)();

  expect(await seen(30_000, true)).toEqual({ active: true, rex: true });
  expect(await seen(1000, false)).toEqual({ active: true, rex: false });
  expect(await seen(DESK_IDLE_MS, true)).toEqual(AWAY);
  expect(await seen(DESK_IDLE_MS + 1000, true)).toEqual(AWAY);
});

it('looks for Rex only while the owner is at the Mac', async () => {
  const idle = mac({ idleMs: DESK_IDLE_MS * 2, rex: true });

  await hostDesk('darwin', idle.run)();

  expect(idle.asked).toEqual(['/usr/sbin/ioreg -c IOHIDSystem -d 4 -r -k HIDIdleTime']);
});

it('counts the owner away when the tools fail or print nothing it can read', async () => {
  expect(await hostDesk('darwin', async () => undefined)()).toEqual(AWAY);
  expect(await hostDesk('darwin', async () => '')()).toEqual(AWAY);
  expect(await hostDesk('darwin', async () => 'garbled')()).toEqual(AWAY);
  expect(
    await hostDesk('darwin', async () => {
      throw new Error('spawn failed');
    })(),
  ).toEqual(AWAY);
});

it('counts Rex closed when lsappinfo fails while the owner is at the Mac', async () => {
  const desk = hostDesk('darwin', async ([command]) =>
    command === '/usr/sbin/ioreg' ? hid(1000) : undefined,
  );

  expect(await desk()).toEqual({ active: true, rex: false });
});

it('looks again only after a few seconds, so a burst of notices shares one look', async () => {
  let now = 0;
  let idleMs = 1000;
  let looks = 0;

  const desk = hostDesk(
    'darwin',
    async ([command]) => {
      if (command !== '/usr/sbin/ioreg') return '';

      looks += 1;

      return hid(idleMs);
    },
    () => now,
  );

  expect(await Promise.all([desk(), desk()])).toEqual([
    { active: true, rex: false },
    { active: true, rex: false },
  ]);
  idleMs = DESK_IDLE_MS * 2;
  expect((await desk()).active).toBe(true);
  now = 5000;
  expect(await desk()).toEqual(AWAY);
  expect(looks).toBe(2);
});

it('never counts the owner at a Mac off a Mac', async () => {
  expect(await hostDesk('linux')()).toEqual(AWAY);
  expect(await hostDesk('win32')()).toEqual(AWAY);
});
