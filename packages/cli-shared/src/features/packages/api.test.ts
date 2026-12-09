import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const capture = mock(async (_command: string, _args: string[], _options?: { cwd: string }) => ({
  exitCode: 1,
  stdout: '',
  stderr: '',
}));

await mock.module('@visor/cli-shared/process/shell', () => ({ runCapture: capture }));

const { getInstalledPackages, getNewerVersions, getOutdatedPackages, getVersionBumpLabel } =
  await import('@visor/cli-shared/features/packages/api');

describe('getInstalledPackages', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'visor-packages-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('reads dependencies and devDependencies', () => {
    const pkg = {
      dependencies: {
        react: '^18.3.1',
        zod: '~3.24.2',
      },
      devDependencies: {
        typescript: '^5.7.3',
      },
    };

    writeFileSync(join(tempDir, 'package.json'), JSON.stringify(pkg));

    const result = getInstalledPackages(tempDir);

    expect(result).toHaveLength(3);

    const react = result.find((p) => p.name === 'react');

    expect(react?.current).toBe('18.3.1');
    expect(react?.type).toBe('dep');

    const ts = result.find((p) => p.name === 'typescript');

    expect(ts?.current).toBe('5.7.3');
    expect(ts?.type).toBe('devDep');
  });

  it('strips ^ and ~ prefixes from versions', () => {
    const pkg = {
      dependencies: {
        foo: '^1.0.0',
        bar: '~2.0.0',
        baz: '3.0.0',
      },
    };

    writeFileSync(join(tempDir, 'package.json'), JSON.stringify(pkg));

    const result = getInstalledPackages(tempDir);

    expect(result.find((p) => p.name === 'bar')?.current).toBe('2.0.0');
    expect(result.find((p) => p.name === 'baz')?.current).toBe('3.0.0');
    expect(result.find((p) => p.name === 'foo')?.current).toBe('1.0.0');
  });

  it('returns sorted by name', () => {
    const pkg = {
      dependencies: {
        zlib: '1.0.0',
        axios: '2.0.0',
        moment: '3.0.0',
      },
    };

    writeFileSync(join(tempDir, 'package.json'), JSON.stringify(pkg));

    const result = getInstalledPackages(tempDir);

    expect(result.map((p) => p.name)).toEqual(['axios', 'moment', 'zlib']);
  });

  it('handles empty package.json', () => {
    writeFileSync(join(tempDir, 'package.json'), '{}');

    const result = getInstalledPackages(tempDir);

    expect(result).toEqual([]);
  });
});

describe('getOutdatedPackages', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'visor-outdated-'));
  });

  afterEach(() => {
    capture.mockReset();
    rmSync(tempDir, { recursive: true, force: true });
  });

  const outdatedIn = async (directory: string, output: unknown) => {
    const cwd = join(tempDir, directory);

    mkdirSync(cwd);
    capture.mockResolvedValue({ exitCode: 1, stdout: JSON.stringify(output), stderr: '' });

    return getOutdatedPackages(cwd);
  };

  it('keeps a declared package that is not installed yet', async () => {
    const outdated = await outdatedIn('missing', {
      'is-number': { wanted: '6.0.0', latest: '7.0.0', dependent: 'missing' },
    });

    expect(outdated).toEqual({ 'is-number': { wanted: '6.0.0', latest: '7.0.0' } });
  });

  it("takes a workspaces root's own entry when several workspaces use the package", async () => {
    const entry = (current: string, dependent: string, location: string) => ({
      current,
      wanted: current,
      latest: '7.0.0',
      dependent,
      location: `/work/ws/${location}node_modules/is-number`,
    });

    const outdated = await outdatedIn('ws', {
      'is-number': [
        entry('6.0.0', 'a', 'packages/a/'),
        entry('4.0.0', 'b', 'packages/b/'),
        entry('5.0.0', 'ws', ''),
      ],
    });

    expect(outdated).toEqual({
      'is-number': { current: '5.0.0', wanted: '5.0.0', latest: '7.0.0' },
    });
  });

  it('takes the first entry when none belongs to the directory', async () => {
    const outdated = await outdatedIn('elsewhere', {
      'is-number': [
        { current: '6.0.0', wanted: '6.0.0', latest: '7.0.0', dependent: 'a' },
        { current: '4.0.0', wanted: '4.0.0', latest: '7.0.0', dependent: 'b' },
      ],
    });

    expect(outdated['is-number']?.current).toBe('6.0.0');
  });

  it('skips an entry it cannot read and keeps the rest', async () => {
    const outdated = await outdatedIn('project', {
      broken: { current: '1.0.0' },
      'is-number': { current: '6.0.0', wanted: '6.0.0', latest: '7.0.0', dependent: 'project' },
    });

    expect(Object.keys(outdated)).toEqual(['is-number']);
  });
});

describe('getNewerVersions', () => {
  it('lists newer releases, newest first, past prereleases and what is not a version', async () => {
    const versions = ['0.9.0', '1.0.0', '1.1.0', '2.0.0-beta.1', '', 'latest', '1.10.0', '1.2.0'];

    capture.mockResolvedValueOnce({ exitCode: 0, stdout: JSON.stringify(versions), stderr: '' });

    expect(await getNewerVersions('demo', '1.0.0')).toEqual(['1.10.0', '1.2.0', '1.1.0']);
  });
});

describe('getVersionBumpLabel', () => {
  it.each([
    ['2.0.0', 'major'],
    ['1.1.0', 'minor'],
    ['1.0.1', 'patch'],
  ])('reads 1.0.0 to %s as a %s bump', (target, bump) => {
    expect(getVersionBumpLabel('1.0.0', target)).toBe(bump);
  });

  it('reads a v prefix and a prerelease, and nothing that is not a version', () => {
    expect(getVersionBumpLabel('v2.0.0', '3.0.0-beta.1')).toBe('major');
    expect(getVersionBumpLabel('not-a-version', '1.0.0')).toBe('');
    expect(getVersionBumpLabel('1.0.0', '')).toBe('');
  });
});
