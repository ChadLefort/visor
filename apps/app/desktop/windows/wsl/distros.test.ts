import { expect, test } from 'bun:test';

import { createWsl } from './command';
import type { Wsl, WslResult } from './command';
import { installUbuntu, readWslState } from './distros';
import { RECORDED } from './real-wsl.fixture';

type Answer = { exitCode: number; stdout: string | Buffer };

const FAILED: Answer = { exitCode: -1, stdout: '' };
const DONE: Answer = { exitCode: 0, stdout: '' };

const answering = (answers: Record<string, Answer>): Wsl => ({
  run: async ({ args }): Promise<WslResult> => {
    const { exitCode, stdout } = answers[args[0] ?? ''] ?? FAILED;

    return { exitCode, stdout: String(stdout), stderr: '' };
  },
  hold: () => ({ ended: Promise.resolve(), release: () => {} }),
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
  });
  expect(await state('Wsl/WSL_E_DEFAULT_DISTRO_NOT_FOUND', RECORDED.version)).toEqual({
    kind: 'no-distro',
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

test('a PC without wsl.exe has no WSL', async () => {
  expect(await readWslState(createWsl(['/nowhere/wsl.exe']))).toEqual({ kind: 'no-wsl' });
});

test('installing Ubuntu says when Windows has to restart first', async () => {
  const { signal } = new AbortController();
  const install = (answers: Record<string, Answer>) => installUbuntu(answering(answers), signal);

  expect(await install({ '--install': DONE, '--list': RECORDED.list })).toBe('installed');
  expect(await install({ '--install': DONE, '--version': RECORDED.version })).toBe('restart');
  await expect(
    install({ '--install': { ...FAILED, stdout: 'Error code: Wsl/Service/0x80370102' } }),
  ).rejects.toMatchObject({ code: 'virtualization-off' });
  await expect(install({ '--install': RECORDED.noSuchDistro })).rejects.toMatchObject({
    code: 'ubuntu-failed',
  });
});
