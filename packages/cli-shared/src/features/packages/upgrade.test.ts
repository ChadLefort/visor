import { afterEach, expect, it, mock } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const capture = mock(async (_command: string, _args: string[], _options: { cwd: string }) => ({
  exitCode: 0,
  stdout: 'installed',
  stderr: '',
}));

await mock.module('@visor/cli-shared/process/shell', () => ({ runCapture: capture }));

const { upgradePackage } = await import('./api');
const directories: string[] = [];

const fixture = async (manager: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'package-upgrade-'));

  directories.push(directory);
  await writeFile(join(directory, 'package.json'), JSON.stringify({ packageManager: manager }));

  return directory;
};

afterEach(async () => {
  capture.mockClear();
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

it('upgrades a dependency with npm and returns its output', async () => {
  const cwd = await fixture('npm@10.0.0');

  expect(await upgradePackage('example', '2.0.0', true, cwd)).toEqual({
    ok: true,
    output: 'installed',
  });
  expect(capture).toHaveBeenCalledWith('npm', ['install', 'example@2.0.0', '--save-dev'], { cwd });
});

it('reports failed upgrades using stderr', async () => {
  const cwd = await fixture('npm@10.0.0');

  capture.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: 'rejected' });
  expect(await upgradePackage('example', '2.0.0', false, cwd)).toEqual({
    ok: false,
    output: 'rejected',
  });
});
