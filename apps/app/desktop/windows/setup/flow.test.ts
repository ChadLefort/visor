import { afterEach, expect, test } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { pretendPc } from './pretend-pc.fixture';
import type { PretendPc } from './pretend-pc.fixture';

const pcs: PretendPc[] = [];

afterEach(async () => {
  for (const pc of pcs.splice(0)) await pc.remove();
});

const withDistros = async (distros?: Parameters<typeof pretendPc>[0]) => {
  const pc = await pretendPc(distros);

  pcs.push(pc);

  return pc;
};

const READY = { wsl: 2, user: 'sam' } as const;

const inWsl = (distro: string) => ({ kind: 'wsl', visor: { distro } });

test('from no WSL to Visor in Ubuntu, with a restart in between', async () => {
  const pc = await withDistros();
  const first = pc.open();

  await first.sees({ kind: 'needs-wsl' });
  first.press({ action: 'install-wsl' });
  await first.sees({ kind: 'restart', opensItself: true });
  first.press({ action: 'restart-later' });
  expect(await first.result).toBe('closed');

  const beforeRestart = pc.open();

  await beforeRestart.sees({ kind: 'restart' });
  beforeRestart.press({ action: 'restart-now' });
  expect(await beforeRestart.result).toBe('closed');
  expect(pc.did.at(-1)).toBe('restart');

  pc.startAgain();

  const after = pc.open();

  await after.sees({ kind: 'make-user', distro: 'Ubuntu', name: 'sam' });
  after.press({ action: 'make-user', name: 'sam', password: 'one', again: 'two' });
  await after.sees({ kind: 'make-user', error: { field: 'again' } });
  after.press({ action: 'make-user', name: 'sam', password: 'one', again: 'one' });

  expect(await after.result).toMatchObject(inWsl('Ubuntu'));
  expect(after.shown.map(({ kind }) => kind)).not.toContain('install-ubuntu');
  expect(after.shown).toContainEqual(
    expect.objectContaining({ kind: 'setting-up', step: { kind: 'installing' } }),
  );
  expect(JSON.stringify(after.shown)).not.toContain('"one"');
});

test('pressing No, a PC that will not restart and a lost RunOnce each say what to do', async () => {
  const pc = await withDistros();

  pc.allows = false;
  pc.keepsRunOnce = false;
  pc.restarts = false;

  const setup = pc.open();

  await setup.sees({ kind: 'needs-wsl' });
  setup.press({ action: 'install-wsl' });
  await setup.sees({
    kind: 'needs-wsl',
    error: 'WSL wasn’t installed. Allow it when Windows asks, and check your internet connection.',
  });
  pc.allows = true;
  setup.press({ action: 'install-wsl' });
  await setup.sees({ kind: 'restart', opensItself: false });
  setup.press({ action: 'restart-now' });
  await setup.sees({
    kind: 'restart',
    error: 'Windows didn’t restart. Restart it from the Start menu.',
  });
});

test('WSL that works without a restart is not said to need one', async () => {
  const pc = await withDistros({});

  await pc.saved.write({ wslInstalledAt: Date.now() });

  const setup = pc.open();

  await setup.sees({ kind: 'make-user' });
  expect(setup.shown.map(({ kind }) => kind)).not.toContain('restart');
});

test('a restart that did not finish WSL is not asked for again', async () => {
  const pc = await withDistros({});

  await pc.saved.write({ wslInstalledAt: 1 });
  pc.bootedAt = 2;
  pc.needsRestart = true;

  await pc.open().sees({ kind: 'problem', code: 'ubuntu-failed' });
});

test('WSL without a distro offers Ubuntu, and Cancel goes back to the offer', async () => {
  const pc = await withDistros({});
  const { promise, resolve } = Promise.withResolvers<void>();
  const setup = pc.open();

  pc.installing = promise;
  await setup.sees({ kind: 'install-ubuntu' });
  setup.press({ action: 'install-ubuntu' });
  await setup.sees({ kind: 'setting-up', step: { kind: 'distro' } });
  setup.press({ action: 'cancel' });
  resolve();
  await setup.sees({ kind: 'install-ubuntu' });
  setup.press({ action: 'install-ubuntu' });
  await setup.sees({ kind: 'make-user' });
  setup.close();
  expect(await setup.result).toBe('closed');
});

test('Ubuntu that came from the Microsoft Store after a failed install is used', async () => {
  const pc = await withDistros({});

  await pc.saved.write({ wslInstalledAt: 1 });
  pc.bootedAt = 2;
  pc.needsRestart = true;

  const setup = pc.open();

  await setup.sees({ kind: 'problem', code: 'ubuntu-failed' });
  pc.distros = { 'Ubuntu-24.04': READY };
  setup.press({ action: 'try-again' });
  expect(await setup.result).toMatchObject(inWsl('Ubuntu-24.04'));
  expect(pc.did).toEqual(['install Ubuntu', 'launch Ubuntu-24.04']);
});

test('installing WSL instead of a Visor that is gone is finished after the restart', async () => {
  const pc = await withDistros();

  await pc.saved.write({ connect: { kind: 'visor', url: 'http://127.0.0.1:1' } });

  const setup = pc.open();

  await setup.sees({ kind: 'another-visor' });
  setup.press({ action: 'back' });
  await setup.sees({ kind: 'needs-wsl' });
  setup.press({ action: 'install-wsl' });
  await setup.sees({ kind: 'restart' });

  pc.startAgain();
  await pc.open().sees({ kind: 'make-user', distro: 'Ubuntu' });
});

test('leaving a saved Visor that is gone asks before anything is set up in a distro', async () => {
  const pc = await withDistros({ Debian: READY });
  const saved = { connect: { kind: 'visor' as const, url: 'http://127.0.0.1:1' } };

  await pc.saved.write(saved);

  const setup = pc.open();

  await setup.sees({ kind: 'another-visor' });
  setup.press({ action: 'back' });
  await setup.sees({ kind: 'choose' });
  expect(pc.did).toEqual([]);
  expect(await pc.saved.read()).toEqual(saved);

  setup.press({ action: 'choose', distro: 'Debian' });
  expect(await setup.result).toMatchObject(inWsl('Debian'));
});

test('a window closed while Visor starts ends setup only once that Visor is stopped again', async () => {
  const pc = await withDistros({ Ubuntu: READY });
  const launched = Promise.withResolvers<void>();
  const { launches } = pc;

  pc.launches = async () => {
    await launched.promise;

    const { stdout, ...rest } = await launches();

    return { ...rest, stdout: JSON.stringify({ ...JSON.parse(stdout), started: true }) };
  };

  const setup = pc.open();
  const ended = setup.result.then(() => pc.did.push('setup ended'));

  await eventually(() => pc.did.includes('launch Ubuntu'));
  setup.close();
  launched.resolve();
  await ended;
  expect(pc.did).toEqual(['launch Ubuntu', 'stop Ubuntu', 'setup ended']);
});

test('one distro on WSL 2 opens at once, whatever else is on WSL 1', async () => {
  const pc = await withDistros({ Old: { wsl: 1 }, Debian: READY });
  const setup = pc.open();

  expect(await setup.result).toMatchObject(inWsl('Debian'));
  expect(new Set(setup.shown.map(({ kind }) => kind))).toEqual(new Set(['opening']));
});

test('several distros ask once, and the choice is kept while the distro is there', async () => {
  const pc = await withDistros({ Ubuntu: READY, Debian: READY });
  const setup = pc.open();

  await setup.sees({ kind: 'choose' });
  setup.press({ action: 'choose', distro: 'Debian' });
  expect(await setup.result).toMatchObject(inWsl('Debian'));

  expect(await pc.open().result).toMatchObject(inWsl('Debian'));

  pc.distros = { Ubuntu: READY, Fedora: READY };
  await pc.open().sees({ kind: 'choose' });
});

test('a distro on WSL 1 is upgraded first', async () => {
  const pc = await withDistros({ Ubuntu: { wsl: 1, user: 'sam' } });
  const setup = pc.open();

  await setup.sees({ kind: 'choose' });
  setup.press({ action: 'upgrade', distro: 'Ubuntu' });
  await setup.sees({ kind: 'choose', selected: 'Ubuntu' });
  setup.press({ action: 'choose', distro: 'Ubuntu' });
  expect(await setup.result).toMatchObject(inWsl('Ubuntu'));
});

test('an older copy is updated, and a cancelled one leaves by the way it came', async () => {
  const pc = await withDistros({
    Ubuntu: { ...READY, builds: ['0.1.0-aaaaaaaaaaaa'] },
    Debian: READY,
  });

  const launching = Promise.withResolvers<{ exitCode: number; stdout: string; stderr: string }>();

  pc.launches = () => launching.promise;

  const setup = pc.open();

  await setup.sees({ kind: 'choose' });
  setup.press({ action: 'choose', distro: 'Ubuntu' });
  await setup.sees({ kind: 'setting-up', update: true, step: { kind: 'starting' } });
  setup.press({ action: 'cancel' });
  await setup.sees({ kind: 'setting-up', cancelling: true });
  launching.resolve({ exitCode: 0, stdout: '', stderr: '' });
  await setup.sees({ kind: 'choose', selected: 'Ubuntu' });
});

test('WSL that a person updated by hand is not updated again', async () => {
  const pc = await withDistros({
    Ubuntu: { ...READY, broken: 'Error code: Wsl/Service/E_UNEXPECTED' },
  });

  pc.version = '2.4.11.0';
  pc.updates = false;

  const setup = pc.open();

  await setup.sees({ kind: 'problem', code: 'wsl-outdated' });
  setup.press({ action: 'update-wsl' });
  await setup.sees({ kind: 'problem', code: 'wsl-update-failed' });

  pc.version = '3.0.5.0';
  pc.distros = { Ubuntu: READY };
  setup.press({ action: 'try-again' });
  expect(await setup.result).toMatchObject(inWsl('Ubuntu'));
  expect(pc.did).toEqual(['update WSL', 'launch Ubuntu']);
});

test('nothing more happens in a distro once the window is closed', async () => {
  const pc = await withDistros({ Ubuntu: { wsl: 2 } });
  const setup = pc.open();

  await setup.sees({ kind: 'make-user' });
  setup.press({ action: 'make-user', name: 'sam', password: 'one', again: 'one' });
  setup.close();
  expect(await setup.result).toBe('closed');
  await eventually(() => pc.did.includes('make a user'));
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
  expect(pc.looks).toBe(1);
});

test('virtualization that is off opens the guide, and is checked again', async () => {
  const pc = await withDistros({
    Ubuntu: { ...READY, broken: 'Error code: Wsl/Service/CreateVm/HCS/HCS_E_HYPERV_NOT_INSTALLED' },
  });

  const setup = pc.open();

  await setup.sees({ kind: 'virtualization' });
  setup.press({ action: 'open-guide' });
  await setup.sees({ kind: 'virtualization' });
  expect(pc.did).toEqual(['open https://aka.ms/enablevirtualization']);

  pc.distros = { Ubuntu: READY };
  setup.press({ action: 'check-again' });
  expect(await setup.result).toMatchObject(inWsl('Ubuntu'));
});

test('a backend that refuses to start says why, and can be tried again or left', async () => {
  const pc = await withDistros({ Ubuntu: READY, Debian: READY });
  const { launches } = pc;

  pc.launches = () => ({
    exitCode: 1,
    stdout: JSON.stringify({ error: { code: 'refused', message: 'Locked.' } }),
    stderr: '',
  });
  await pc.saved.write({ connect: { kind: 'distro', name: 'Ubuntu' } });

  const setup = pc.open();

  await setup.sees({ kind: 'problem', code: 'refused', detail: 'Locked.', otherDistros: true });
  setup.press({ action: 'choose-distro' });
  await setup.sees({ kind: 'choose' });

  const again = pc.open();

  await again.sees({ kind: 'problem', code: 'refused' });
  pc.launches = launches;
  again.press({ action: 'try-again' });
  expect(await again.result).toMatchObject(inWsl('Ubuntu'));
});

test('another Visor needs no WSL, now or the next time', async () => {
  const pc = await withDistros();
  const setup = pc.open();

  await setup.sees({ kind: 'needs-wsl' });
  setup.press({ action: 'another-visor' });
  await setup.sees({ kind: 'another-visor', address: '' });
  setup.press({ action: 'connect', address: 'not an address' });
  await setup.sees({ kind: 'another-visor', address: 'not an address' });
  setup.press({ action: 'connect', address: `${pc.origin}/not-a-visor/` });
  expect(await setup.result).toEqual({ kind: 'visor', url: pc.origin });

  const next = pc.open();

  expect(await next.result).toEqual({ kind: 'visor', url: pc.origin });
  expect(next.shown).toEqual([{ kind: 'opening' }]);

  await pc.saved.write({ connect: { kind: 'visor', url: 'http://127.0.0.1:1' } });

  const gone = pc.open();

  await gone.sees({ kind: 'another-visor', address: 'http://127.0.0.1:1' });
  gone.press({ action: 'back' });
  await gone.sees({ kind: 'needs-wsl' });
});

const switching = (pc: PretendPc, leave: () => Promise<boolean>) =>
  pc.open({ kind: 'switch', from: { distro: () => 'Ubuntu', leave } });

test('the Visor in use is left before the next one starts, or kept', async () => {
  const pc = await withDistros({ Ubuntu: READY, Debian: READY });

  const setup = switching(pc, async () => {
    pc.did.push('left');

    return true;
  });

  await setup.sees({ kind: 'choose', selected: 'Ubuntu' });
  setup.press({ action: 'choose', distro: 'Debian' });
  expect(await setup.result).toMatchObject(inWsl('Debian'));
  expect(pc.did).toEqual(['left', 'launch Debian']);

  const kept = switching(pc, async () => false);

  await kept.sees({ kind: 'choose' });
  kept.press({ action: 'choose', distro: 'Debian' });
  await kept.sees({ kind: 'choose', selected: 'Debian' });
  kept.press({ action: 'choose', distro: 'Ubuntu' });
  expect(await kept.result).toBe('closed');
  expect(pc.did).toEqual(['left', 'launch Debian']);
});

test('a distro that stopped is started again when asked', async () => {
  const pc = await withDistros({ Ubuntu: READY });
  const setup = pc.open({ kind: 'stopped', distro: 'Ubuntu' });

  await setup.sees({ kind: 'problem', code: 'stopped' });
  expect(pc.did).toEqual([]);
  setup.press({ action: 'try-again' });
  expect(await setup.result).toMatchObject(inWsl('Ubuntu'));
});

const connecting = async (distro: Parameters<typeof pretendPc>[0] = { Ubuntu: READY }) => {
  const pc = await withDistros(distro);
  const using = { distro: 'Ubuntu' as string | undefined, agrees: true };

  const open = () =>
    pc.open({
      kind: 'network',
      distro: 'Ubuntu',
      from: {
        distro: () => using.distro,
        leave: async () => {
          if (!using.agrees) return false;

          if (using.distro) pc.did.push('left');

          using.distro = undefined;

          return true;
        },
      },
    });

  return { pc, using, open };
};

const DECLINED =
  'Windows didn’t let Visor change its firewall, so nothing changed. Allow it when Windows asks.';

test('connecting to the network restarts WSL only once everything before it worked', async () => {
  const { pc, using, open } = await connecting();
  const setup = open();

  pc.allows = false;
  await setup.sees({ kind: 'network', distro: 'Ubuntu', restartsWsl: true });
  setup.press({ action: 'connect-network' });
  await setup.sees({ kind: 'network', error: DECLINED });
  expect(pc.did).toEqual([]);

  pc.allows = true;
  pc.online = false;
  setup.press({ action: 'connect-network' });
  await setup.sees({ kind: 'problem', code: 'avahi-failed' });
  expect(pc.did.splice(0)).toEqual(['open the ports', 'install Avahi in Ubuntu']);

  pc.online = true;
  using.agrees = false;
  setup.press({ action: 'try-again' });
  expect(await setup.result).toBe('closed');
  expect(pc.did.splice(0)).toEqual(['open the ports', 'install Avahi in Ubuntu']);

  using.agrees = true;

  const { promise, resolve } = Promise.withResolvers<void>();

  pc.freed = promise;

  const again = open();

  await again.sees({ kind: 'network' });
  again.press({ action: 'connect-network' });
  await again.sees({ kind: 'network', doing: 'port' });
  expect(pc.did).not.toContain('launch Ubuntu');
  resolve();
  expect(await again.result).toMatchObject({ ...inWsl('Ubuntu'), offersNetwork: false });
  expect(pc.did).toEqual([
    'open the ports',
    'install Avahi in Ubuntu',
    'left',
    'mirror the network',
    'shut down WSL',
    'launch Ubuntu',
  ]);
});

test('WSL that is on the network already keeps running, and only Visor restarts', async () => {
  const { pc, open } = await connecting();

  pc.mirrored = true;

  const setup = open();

  await setup.sees({ kind: 'network', restartsWsl: false });
  setup.press({ action: 'connect-network' });
  expect(await setup.result).toMatchObject({ ...inWsl('Ubuntu'), offersNetwork: false });
  expect(pc.did).toEqual(['open the ports', 'install Avahi in Ubuntu', 'left', 'launch Ubuntu']);
});

test('a PC that keeps WSL on a network of its own says so, and still opens Visor', async () => {
  const { pc, open } = await connecting();

  pc.mirrors = false;

  const setup = open();

  await setup.sees({ kind: 'network' });
  setup.press({ action: 'connect-network' });
  await setup.sees({ kind: 'problem', code: 'network-failed' });
  setup.press({ action: 'try-again' });
  expect(await setup.result).toMatchObject({ ...inWsl('Ubuntu'), offersNetwork: true });
});

test('a Windows that can’t put WSL on the network never offers it', async () => {
  const pc = await withDistros({ Ubuntu: READY });

  pc.canMirror = false;
  expect(await pc.open().result).toMatchObject({ ...inWsl('Ubuntu'), offersNetwork: false });
});
