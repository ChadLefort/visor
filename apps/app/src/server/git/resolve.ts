import type { GitResolved, GitResolvedCommit } from '@visor/shared/commit-ids';

import type { Git } from './run';

const FOUND = /^([a-f0-9]{40}(?:[a-f0-9]{24})?) commit$/;

/**
 * What each written id names in the checkout, in two reads whatever the count: Git says which object
 * each names, or that it names none or several, then gives the commits' subjects. An id that names a
 * file or a folder names no commit.
 */
export const resolveCommits = async (git: Git, hashes: readonly string[]): Promise<GitResolved> => {
  const asked = [...new Set(hashes)];

  const lines = (
    await git.read(['cat-file', '--batch-check=%(objectname) %(objecttype)'], {
      input: asked.map((hash) => `${hash}\n`).join(''),
    })
  )
    .split('\n')
    .filter(Boolean);

  const ids = lines.map((line) => FOUND.exec(line)?.[1]);
  const found = [...new Set(ids.filter((id) => id !== undefined))];

  const subjects = new Map(
    found.length
      ? (await git.read(['show', '--no-patch', '--format=%H%x00%h%x00%s', ...found]))
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const [id = '', short = '', subject = ''] = line.split('\0');

            return [id, { short, subject }] as const;
          })
      : [],
  );

  const named = (index: number): GitResolvedCommit => {
    const id = ids[index];
    const commit = id && subjects.get(id);

    if (id && commit) return { state: 'found', id, ...commit };

    return lines[index]?.endsWith(' ambiguous') ? { state: 'ambiguous' } : { state: 'missing' };
  };

  return { commits: Object.fromEntries(asked.map((hash, index) => [hash, named(index)])) };
};
