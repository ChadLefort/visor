import type { GitResolved, GitResolvedCommit } from '@visor/shared/git/commit-ids';
import { LRUCache } from 'lru-cache';

import type { Git } from './run';

const FOUND = /^([a-f0-9]{40}(?:[a-f0-9]{24})?) commit$/;

// oxlint-disable-next-line visor/comments -- git objects never change; a fetch can add matches
// A commit found stays what it is. A hash not found, or matching several, may change with a fetch.
const resolved = new LRUCache<string, GitResolvedCommit>({ max: 4096 });

const lookUp = async (git: Git, asked: string[]): Promise<GitResolved['commits']> => {
  if (!asked.length) return {};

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

  return Object.fromEntries(asked.map((hash, index) => [hash, named(index)]));
};

export const resolveCommits = async (git: Git, hashes: readonly string[]): Promise<GitResolved> => {
  const keyOf = (hash: string) => `${git.checkout}\0${hash}`;

  const known = new Map(
    [...new Set(hashes)].flatMap((hash) => {
      const commit = resolved.get(keyOf(hash));

      return commit ? [[hash, commit] as const] : [];
    }),
  );

  const looked = await lookUp(
    git,
    [...new Set(hashes)].filter((hash) => !known.has(hash)),
  );

  for (const [hash, commit] of Object.entries(looked)) {
    if (commit.state === 'found') resolved.set(keyOf(hash), commit);
  }

  return { commits: { ...Object.fromEntries(known), ...looked } };
};
