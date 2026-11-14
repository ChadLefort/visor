import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');

/**
 * What belongs to the owner's employer, his workplace or his machines, which stays in his private
 * repository and never comes back here. Each is a case-insensitive Git pattern written so it doesn't
 * match its own spelling, like `d[e]ssa`, or this file would fail its own check. Add a term as
 * another entry. A short pattern skips binary contents, where random bytes could match it.
 */
const PRIVATE_TERMS = [
  { pattern: 'd[e]ssa', names: "the owner's employer" },
  { pattern: '(^|[^a-z0-9_])a[p]-[0-9]', names: "the owner's workplace ticket keys", text: true },
  { pattern: '/(users|home)/(c[l]efort|c[h]ad)([^a-z0-9_-]|$)', names: "the owner's home folder" },
  // Anywhere, since a scratch folder's path spells it without the slashes.
  { pattern: 'c[l]efort', names: "the owner's account on his machines" },
  { pattern: '192\\.168\\.8[6]\\.', names: "the owner's home network" },
];

const git = (cwd: string, args: string[]) => {
  const result = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });

  // git grep exits 1 when nothing matches.
  if (result.exitCode > 1) throw new Error(result.stderr.toString());

  return result.stdout.toString().split('\n').filter(Boolean);
};

/**
 * Each tracked file whose contents, binary ones too unless `text`, or path match `pattern`, with how
 * many lines do. Never the lines themselves, so a failure doesn't print the term it guards against.
 */
const findTerm = (cwd: string, pattern: string, text = false) => {
  const counts = new Map<string, number>();

  for (const line of git(cwd, ['grep', '-c', '-i', text ? '-I' : '-a', '-E', pattern])) {
    const at = line.lastIndexOf(':');

    counts.set(line.slice(0, at), Number(line.slice(at + 1)));
  }

  for (const path of git(cwd, ['ls-files']))
    if (new RegExp(pattern, 'i').test(path)) counts.set(path, counts.get(path) ?? 0);

  return [...counts].map(([path, lines]) => `${path} (${lines} lines)`).sort();
};

test.each(PRIVATE_TERMS)('no tracked file or path names $names', ({ pattern, names, text }) => {
  const found = findTerm(root, pattern, text);

  expect(
    found,
    `These name ${names}, which belongs in the owner's private repository, not here:\n${found.join('\n')}`,
  ).toEqual([]);
});

test('finds a term in text, binary files and paths, and reports only paths and counts', async () => {
  const repo = await mkdtemp(join(tmpdir(), 'visor-private-terms-'));
  // Built at run time, so this file never holds the word it plants.
  const term = ['zq', 'xw'].join('');

  try {
    git(repo, ['init', '-q']);
    await writeFile(join(repo, 'notes.md'), `one ${term}\ntwo ${term.toUpperCase()}\nthree\n`);
    await writeFile(join(repo, 'image.bin'), Buffer.from([0, 1, 2, ...Buffer.from(term), 0, 3]));
    await writeFile(join(repo, `${term}-plain.txt`), 'nothing here\n');
    await writeFile(join(repo, 'clean.txt'), 'nothing here\n');
    git(repo, ['add', '.']);

    const found = findTerm(repo, 'z[q]xw');

    expect(found).toEqual([
      'image.bin (1 lines)',
      'notes.md (2 lines)',
      `${term}-plain.txt (0 lines)`,
    ]);
    expect(found.join('\n')).not.toContain('one ');
    expect(findTerm(repo, 'z[q]xw', true)).toEqual([
      'notes.md (2 lines)',
      `${term}-plain.txt (0 lines)`,
    ]);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});
