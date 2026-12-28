import { expect, test } from 'bun:test';

import { createWsl } from './command';
import type { Wsl, WslResult } from './command';
import { installUbuntu, readWslState } from './distros';
import { RECORDED } from './real-wsl.fixture';

type Answer = { exitCode: number; stdout: string | Buffer; timedOut?: boolean };

const FAILED: Answer = { exitCode: -1, stdout: '' };
const DONE: Answer = { exitCode: 0, stdout: '' };

type Answers = Record<string, Answer | (() => Answer)>;

const answering = (answers: Answers): Wsl => ({
  run: async ({ args }): Promise<WslResult> => {
    const answer = answers[args[0] ?? ''] ?? FAILED;
    const { stdout, ...rest } = typeof answer === 'function' ? answer() : answer;

    return { ...rest, stdout: String(stdout), stderr: '' };
  },
  hold: () => ({ ended: Promise.resolve(), tell: () => {}, release: () => {} }),
});

const listing = (...lines: string[]) =>
  answering({ '--list': { exitCode: 0, stdout: lines.join('\r\n') } });

test('reads the distros a real wsl.exe lists', async () => {
  expect(await readWslState(answering({ '--list': RECORDED.list }))).toEqual({
    kind: 'distros',
    distros: [
      { name: 'Ubuntu-24.04', isDefault: true, wsl: 2 },
      { name: 'Ubuntu', isDefault: false, wsl: 2 },
    ],
  });
});

test('reads a translated list, and tells WSL 1 from WSL 2', async () => {
  const wsl = listing(
    '  NOM       ÉTAT                    VERSION',
    '  Debian    Arrêté                  1',
    '* Arch_2    En cours d’exécution    2',
  );

  expect(await readWslState(wsl)).toEqual({
    kind: 'distros',
    distros: [
      { name: 'Debian', isDefault: false, wsl: 1 },
      { name: 'Arch_2', isDefault: true, wsl: 2 },
    ],
  });
});

test('leaves out the distros other programs keep for themselves', async () => {
  const docker = '* docker-desktop         Running    2';

  expect(await readWslState(listing(docker, '  docker-desktop-data    Stopped    2'))).toEqual({
    kind: 'no-distro',
    others: true,
  });
  expect(await readWslState(listing(docker, '  Ubuntu    Stopped    2'))).toEqual({
    kind: 'distros',
    distros: [{ name: 'Ubuntu', isDefault: false, wsl: 2 }],
  });
});

test('tells no distro from no WSL when the list fails', async () => {
  const state = (list: string, version = FAILED) =>
    readWslState(answering({ '--list': { ...FAILED, stdout: list }, '--version': version }));

  expect(await state('Aucune distribution installée.', RECORDED.version)).toEqual({
    kind: 'no-distro',
    others: false,
  });
  expect(await state('Wsl/WSL_E_DEFAULT_DISTRO_NOT_FOUND', RECORDED.version)).toEqual({
    kind: 'no-distro',
    others: false,
  });
  expect(await state('WSL n’est pas installé.')).toEqual({ kind: 'no-wsl' });
  expect(await state('Wsl/WSL_E_WSL_OPTIONAL_COMPONENT_REQUIRED', RECORDED.version)).toEqual({
    kind: 'no-wsl',
  });
  await expect(state('Wsl/Service/E_UNEXPECTED', RECORDED.version)).rejects.toMatchObject({
    code: 'wsl-failed',
    detail: 'Wsl/Service/E_UNEXPECTED',
  });
});

test('a WSL that takes too long is not taken for having no distro, or for no WSL', async () => {
  const slow = { ...FAILED, timedOut: true };

  await expect(
    readWslState(answering({ '--list': slow, '--version': RECORDED.version })),
  ).rejects.toMatchObject({ code: 'wsl-failed' });
  await expect(
    readWslState(answering({ '--list': slow, '--version': slow })),
  ).rejects.toMatchObject({ code: 'wsl-failed' });
});

test('a PC without wsl.exe has no WSL', async () => {
  expect(await readWslState(createWsl(['/nowhere/wsl.exe']))).toEqual({ kind: 'no-wsl' });
});

const versions = (...printed: string[]) => {
  const left = [...printed];

  return () => ({
    exitCode: 0,
    stdout: `WSL-Version: ${left.length > 1 ? left.shift() : left[0]}\r\nKernel: 5.15.167.4-1`,
  });
};

const withoutDistros = (answers: Answers, installs = true) => {
  const ran: string[] = [];
  const before = answering({ '--install': DONE, ...answers });
  const after = answering({ '--list': RECORDED.list });

  const wsl: Wsl = {
    ...before,
    run: (call) => {
      const [command = ''] = call.args;
      const installed = installs && ran.includes('--install');

      ran.push(command);

      return (installed && command === '--list' ? after : before).run(call);
    },
  };

  return { ran, install: () => installUbuntu(wsl, new AbortController().signal) };
};

test('installing Ubuntu says when Windows has to restart first', async () => {
  const installing = (answers: Answers, installs?: boolean) =>
    withoutDistros({ '--version': versions('3.0.5.0'), ...answers }, installs).install();

  expect(await installing({})).toBe('installed');
  expect(await installing({}, false)).toBe('restart');
  await expect(
    installing({ '--install': { ...FAILED, stdout: 'Error code: Wsl/Service/0x80370102' } }),
  ).rejects.toMatchObject({ code: 'virtualization-off' });
  await expect(installing({ '--install': RECORDED.noSuchDistro })).rejects.toMatchObject({
    code: 'ubuntu-failed',
  });
});

test('a distro that came from somewhere else in the meantime is used, not installed over', async () => {
  const { ran, install } = withoutDistros({ '--list': RECORDED.list });

  expect(await install()).toBe('installed');
  expect(ran).toEqual(['--list']);
});

test('a WSL too old for current Ubuntu is updated before Ubuntu is installed', async () => {
  const updating = (after: string) =>
    withoutDistros({
      '--version': versions('2.4.11.0', '2.4.11.0', after),
      '--update': DONE,
    });

  const updated = updating('2.5.1.0');

  expect(await updated.install()).toBe('installed');
  expect(updated.ran.filter((command) => command !== '--version')).toEqual([
    '--list',
    '--update',
    '--install',
    '--list',
  ]);

  const stuck = updating('2.4.11.0');

  await expect(stuck.install()).rejects.toMatchObject({ code: 'wsl-update-failed' });
  expect(stuck.ran).not.toContain('--install');
});

test('an update that would stop Docker waits for the person', async () => {
  const { ran, install } = withoutDistros({
    '--list': { exitCode: 0, stdout: '* docker-desktop         Running    2' },
    '--version': versions('2.4.11.0', '2.5.1.0'),
  });

  await expect(install()).rejects.toMatchObject({ code: 'wsl-outdated' });
  expect(ran).toEqual(['--list', '--version']);
});
