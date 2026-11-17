import { expect, test } from 'bun:test';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');

// Workplace and machine names the owner keeps out of this repository. Stored reversed so this file
// neither spells them nor matches its own check.
const reversed = (words: string[]) => words.map((word) => [...word].reverse().join(''));

const PRIVATE_TERMS = [
  {
    names: "the owner's employer",
    pattern: reversed(['assed', 'nosreppa', 'deerutrepa']).join('|'),
    ignoreCase: true,
  },
  {
    names: "the owner's workplace ticket keys",
    pattern: `(^|[^A-Za-z0-9_])${reversed(['PA'])[0]}-[0-9]{3,5}`,
    ignoreCase: false,
  },
  {
    names: "the owner's machines, home folders and network",
    pattern: [
      ...reversed(['sootelgip', '1m-cam', '1m-rosiv', 'pbm-dahc']),
      ...reversed(['trofelc/sresU/', 'trofeldahc/sresU/', 'dahc/emoh/']),
      reversed(['.68.861.291'])[0].replaceAll('.', '\\.'),
    ].join('|'),
    ignoreCase: true,
  },
];

// Jira sites fixtures and docs may name; any other one is a real site.
const PLACEHOLDER_SITES = new Set(['example', 'your-team']);

const grep = (args: string[]) => {
  const result = Bun.spawnSync(['git', 'grep', '-I', ...args], {
    cwd: root,
    stdout: 'pipe',
    stderr: 'pipe',
  });

  // git grep exits 1 when nothing matches.
  if (result.exitCode > 1) throw new Error(result.stderr.toString());

  return result.stdout.toString().split('\n').filter(Boolean);
};

// File names and counts only, so a failure doesn't print the term it guards against.
test.each(PRIVATE_TERMS)('no tracked text file names $names', ({ names, pattern, ignoreCase }) => {
  const found = grep(['-c', ...(ignoreCase ? ['-i'] : []), '-E', pattern]);

  expect(found, `These name ${names}, which stays out of this repository`).toEqual([]);
});

test('every Jira site in the tree is a placeholder', () => {
  const found = grep(['-o', '-i', '-E', '[a-z0-9-]+\\.atlassian\\.net']).filter((line) => {
    const host = line.slice(line.lastIndexOf(':') + 1).split('.')[0] ?? '';

    return !PLACEHOLDER_SITES.has(host.toLowerCase());
  });

  const files = [...new Set(found.map((line) => line.slice(0, line.lastIndexOf(':'))))];

  expect(files, 'These name a real Jira site').toEqual([]);
});
