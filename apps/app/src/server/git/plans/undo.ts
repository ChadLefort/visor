import type { GitActionResult } from '@visor/shared/git/git';

import { deletedRef, tag } from '../reflog';
import type { UndoEntry } from '../reflog';
import { READ_TIMEOUT_MS } from '../run';
import { operationBlocking, outcome } from './plan';
import type { PlanContext } from './plan';

// Default to --keep so undoing other actions refuses rather than overwriting uncommitted work.
const RESETS: Record<string, string> = {
  commit: '--soft',
  'reset-soft': '--soft',
  'reset-mixed': '--mixed',
};

export const runUndo = async (context: PlanContext, entry: UndoEntry): Promise<GitActionResult> => {
  const { git, status } = context;

  if (entry.blocked) return { outcome: 'refused', reason: 'changed', message: entry.blocked };

  const blocking = operationBlocking(status);

  if (blocking) return { outcome: 'refused', reason: 'not-allowed', message: blocking };

  const tagged = tag(`undo:${entry.id}`, `Undo: ${entry.summary}`);
  const here = status.branch ? `refs/heads/${status.branch}` : 'HEAD';

  if (
    status.branch &&
    entry.kind !== 'commit' &&
    entry.moves.some(({ ref, before }) => ref === here && !before)
  ) {
    return {
      outcome: 'refused',
      reason: 'changed',
      message: `${status.branch} is checked out here. Check out another branch first.`,
    };
  }

  for (const { ref, before, after } of entry.moves) {
    const result =
      ref === here && before
        ? await git.run(['reset', RESETS[entry.kind] ?? '--keep', before], {
            env: tagged.env,
          })
        : await git.run(
            [
              'update-ref',
              '--create-reflog',
              '-m',
              tagged.message,
              ...(before ? [ref, before, after ?? ''] : ['-d', ref, after ?? '']),
            ],
            { timeout: READ_TIMEOUT_MS },
          );

    if (!result.ok) return outcome(context, result, `Undo: ${entry.summary}`);

    if (!after) {
      const branch = ref.replace(/^refs\/heads\//, '');

      const markers = (
        await git.read(['for-each-ref', '--format=%(refname)', deletedRef(branch, entry.id)])
      )
        .split('\n')
        .filter(Boolean);

      for (const marker of markers) {
        await git.run(['update-ref', '-d', marker], { timeout: READ_TIMEOUT_MS });
      }
    }
  }

  return { outcome: 'done', message: `Undid: ${entry.summary}.`, undo: tagged.id };
};
