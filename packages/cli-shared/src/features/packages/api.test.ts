import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ansiLink,
  getInstalledPackages,
  parseSemver,
  stripMarkdown,
} from '@visor/cli-shared/features/packages/api';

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
