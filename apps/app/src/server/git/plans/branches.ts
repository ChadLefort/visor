import type { GitAction } from '@visor/shared/git';

import { DELETED, tag, tagTime } from '../reflog';
import {
  commitLines,
  localBranch,
  outcome,
  plan,
  type PlanContext,
  type Planner,
  refusal,
} from './plan';

type Kind<K extends GitAction['kind']> = Extract<GitAction, { kind: K }>;

const KEPT_MS = 30 * 24 * 60 * 60_000;

export const branchCreate: Planner<Kind<'branch-create'>> = async (context, { name, at }) => {
  const { git } = context;
  const summary = `Create branch ${name} at ${at}`;
  const valid = await git.run(['check-ref-format', '--branch', name], { timeout: 15_000 });
  const commit = await git.commitOf(at);

  if (!valid.ok || name.startsWith('-')) return refusal(summary, `${name} can't be a branch name.`);

  if (localBranch(context.refs, name))
    return refusal(summary, `There's already a branch called ${name}.`);

  if (!commit) return refusal(summary, `There's nothing called ${at}.`);

  return plan({
    summary,
    undoable: true,
    run: async () => {
      const tagged = tag('branch-create', summary);

      const made = await git.run(
        ['update-ref', '--create-reflog', '-m', tagged.message, `refs/heads/${name}`, commit, ''],
        {
          timeout: 15_000,
        },
      );

      return outcome(context, made, `Created ${name}.`, tagged.id);
    },
  });
};

// Deleted branches older than a month go for good, the next time one is deleted.
const pruneDeleted = async ({ git }: PlanContext) => {
  const markers = (await git.read(['for-each-ref', '--format=%(refname)', DELETED]))
    .split('\n')
    .filter(Boolean);

  for (const marker of markers)
    if (Date.now() - tagTime(marker.split('/').at(-1) ?? '') > KEPT_MS)
      await git.run(['update-ref', '-d', marker], { timeout: 15_000 });
};

/**
 * Deletes a branch, keeping its tip under refs/visor/deleted so its commits survive gc and undo can
 * bring it back. Commits no other branch, remote branch or tag has are what the preview says is lost.
 */
export const branchDelete: Planner<Kind<'branch-delete'>> = async (context, { name }) => {
  const { git } = context;
  const branch = localBranch(context.refs, name);
  const summary = `Delete branch ${name}`;

  if (!branch) return refusal(summary, `There's no branch called ${name}.`);

  if (branch.current) return refusal(summary, `${name} is checked out here.`);

  if (branch.worktree) return refusal(summary, `It's checked out in ${branch.worktree}.`);

  const lost = await commitLines(git, [
    branch.ref,
    '--not',
    `--exclude=${branch.name}`,
    '--branches',
    '--remotes',
    '--tags',
  ]);

  return plan({
    summary,
    lost: lost.map((line) => `${line}, on no other branch`),
    destructive: lost.length > 0,
    undoable: true,
    state: branch.target,
    run: async () => {
      await pruneDeleted(context);

      const tagged = tag('branch-delete', summary);
      const marker = `${DELETED}/${name}/${tagged.id}`;

      const kept = await git.run(
        ['update-ref', '--create-reflog', '-m', tagged.message, marker, branch.target, ''],
        {
          timeout: 15_000,
        },
      );

      if (!kept.ok) return outcome(context, kept, summary);

      return outcome(
        context,
        await git.run(['branch', '--delete', '--force', name], { timeout: 15_000 }),
        `Deleted ${name}.`,
        tagged.id,
      );
    },
  });
};
