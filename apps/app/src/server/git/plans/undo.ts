import type { GitActionResult } from '@visor/shared/git';

import { DELETED, tag, type UndoEntry } from '../reflog';
import { outcome, type PlanContext } from './plan';

// How the checked-out branch goes back: a commit's undo, or a soft reset's, keeps its changes
// staged, and a mixed reset's leaves them unstaged; anything else refuses rather than touch them.
const RESETS: Record<string, string> = {
  commit: '--soft',
  'reset-soft': '--soft',
  'reset-mixed': '--mixed',
};

/**
 * Puts each ref an action moved back where it was. The checked-out branch goes back with
 * `reset --keep`, which refuses rather than touch uncommitted changes; a commit's undo keeps its
 * changes staged. A deleted branch comes back from its marker, which then goes.
 */
export const runUndo = async (context: PlanContext, entry: UndoEntry): Promise<GitActionResult> => {
  const { git, status } = context;

  if (entry.blocked) return { outcome: 'refused', reason: 'changed', message: entry.blocked };

  if (status.operation)
    return {
      outcome: 'refused',
      reason: 'not-allowed',
      message: `Finish or abort the ${status.operation.kind} first.`,
    };

  const tagged = tag(`undo:${entry.id}`, `Undo: ${entry.summary}`);
  const here = status.branch ? `refs/heads/${status.branch}` : 'HEAD';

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
            {
              timeout: 15_000,
            },
          );

    if (!result.ok) return outcome(context, result, `Undo: ${entry.summary}`);

    if (!after) {
      const branch = ref.replace(/^refs\/heads\//, '');

      const markers = (
        await git.read(['for-each-ref', '--format=%(refname)', `${DELETED}/${branch}/${entry.id}`])
      )
        .split('\n')
        .filter(Boolean);

      for (const marker of markers)
        await git.run(['update-ref', '-d', marker], { timeout: 15_000 });
    }
  }

  return { outcome: 'done', message: `Undid: ${entry.summary}.`, undo: tagged.id };
};
