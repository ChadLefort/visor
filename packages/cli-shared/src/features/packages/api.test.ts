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

const {
  ansiLink,
  getInstalledPackages,
  getOutdatedPackages,
  getVersionBumpLabel,
  parseSemver,
  stripMarkdown,
} = await import('@visor/cli-shared/features/packages/api');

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

describe('stripMarkdown', () => {
  it('removes header markers', () => {
    expect(stripMarkdown('# Title')).toBe('Title');
    expect(stripMarkdown('## Subtitle')).toBe('Subtitle');
    expect(stripMarkdown('### Deep')).toBe('Deep');
  });

  it('removes bold markers', () => {
    expect(stripMarkdown('**bold text**')).toBe('bold text');
  });

  it('removes italic markers', () => {
    expect(stripMarkdown('*italic text*')).toBe('italic text');
  });

  it('removes inline code markers', () => {
    expect(stripMarkdown('use `foo` here')).toBe('use foo here');
  });

  it('converts markdown links to text with url', () => {
    const result = stripMarkdown('[click here](https://example.com)');

    expect(result).toBe('click here (https://example.com)');
  });

  it('converts blockquotes to indented text', () => {
    expect(stripMarkdown('> quoted text')).toBe('  quoted text');
  });

  it('handles mixed markdown', () => {
    const input = '## **Breaking Changes**\n- `foo` was removed\n> See [docs](https://x.com)';
    const result = stripMarkdown(input);

    expect(result).toContain('Breaking Changes');
    expect(result).toContain('foo was removed');
    expect(result).toContain('docs');
    expect(result).toContain('docs (https://x.com)');
  });
});

describe('ansiLink', () => {
  it('wraps text with OSC 8 hyperlink sequences', () => {
    const result = ansiLink('click me', 'https://example.com');

    expect(result).toBe('\u001b]8;;https://example.com\u0007click me\u001b]8;;\u0007');
  });
});

describe('parseSemver', () => {
  it('parses standard semver', () => {
    const result = parseSemver('5.4.1');

    expect(result).toEqual({ major: 5, minor: 4, patch: 1, pre: '' });
  });

  it('strips v prefix', () => {
    const result = parseSemver('v2.0.0');

    expect(result).toEqual({ major: 2, minor: 0, patch: 0, pre: '' });
  });

  it('captures pre-release suffix', () => {
    const result = parseSemver('3.0.0-beta.1');

    expect(result).toEqual({ major: 3, minor: 0, patch: 0, pre: '-beta.1' });
  });

  it('returns null for invalid version', () => {
    expect(parseSemver('not-a-version')).toBeNull();
    expect(parseSemver('')).toBeNull();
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
});
