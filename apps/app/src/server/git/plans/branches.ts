import { DELETED, deletedRef, KEPT_MS, parseDeletedRef, tag, tagTime } from '../reflog';
import { checkedOutElsewhere } from '../refs';
import { READ_TIMEOUT_MS } from '../run';
import { commitLines, localBranch, outcome, plan, refusal } from './plan';
import type { Kind, PlanContext, Planner } from './plan';

export const branchCreate: Planner<Kind<'branch-create'>> = async (context, { name, at }) => {
  const { git } = context;
  const summary = `Create branch ${name} at ${at}`;
  const valid = await git.run(['check-ref-format', '--branch', name], { timeout: READ_TIMEOUT_MS });
  const commit = await git.commitOf(at);

  if (!valid.ok || name.startsWith('-')) return refusal(summary, `${name} can't be a branch name.`);

  if (localBranch(context.refs, name)) {
    return refusal(summary, `There's already a branch called ${name}.`);
  }

  if (!commit) return refusal(summary, `There's nothing called ${at}.`);

  return plan({
    summary,
    undoable: true,
    run: async () => {
      const tagged = tag('branch-create', summary);

      const made = await git.run(
        ['update-ref', '--create-reflog', '-m', tagged.message, `refs/heads/${name}`, commit, ''],
        { timeout: READ_TIMEOUT_MS },
      );

      return outcome(context, made, `Created ${name}.`, tagged.id);
    },
  });
};

const pruneDeleted = async ({ git }: PlanContext) => {
  const markers = (await git.read(['for-each-ref', '--format=%(refname)', DELETED]))
    .split('\n')
    .filter(Boolean);

  for (const marker of markers) {
    const parsed = parseDeletedRef(marker);

    if (parsed && Date.now() - tagTime(parsed.id) > KEPT_MS) {
      await git.run(['update-ref', '-d', marker], { timeout: READ_TIMEOUT_MS });
    }
  }
};

export const branchDelete: Planner<Kind<'branch-delete'>> = async (context, { name }) => {
  const { git } = context;
  const branch = localBranch(context.refs, name);
  const summary = `Delete branch ${name}`;

  if (!branch) return refusal(summary, `There's no branch called ${name}.`);

  if (branch.current) return refusal(summary, `${name} is checked out here.`);

  const elsewhere = checkedOutElsewhere(branch.worktree);

  if (elsewhere) return refusal(summary, elsewhere);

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
      // Keep the tip under refs/visor/deleted so commits survive gc while undoable.
      const marker = deletedRef(name, tagged.id);

      const kept = await git.run(
        ['update-ref', '--create-reflog', '-m', tagged.message, marker, branch.target, ''],
        { timeout: READ_TIMEOUT_MS },
      );

      if (!kept.ok) return outcome(context, kept, summary);

      return outcome(
        context,
        await git.run(['branch', '--delete', '--force', name], { timeout: READ_TIMEOUT_MS }),
        `Deleted ${name}.`,
        tagged.id,
      );
    },
  });
};
