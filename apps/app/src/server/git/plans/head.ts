import { tag } from '../reflog';
import { checkedOutElsewhere } from '../refs';
import {
  count,
  DIRTY,
  dirty,
  localBranch,
  mergeConflicts,
  NO_EDITOR,
  operationBlocking,
  outcome,
  plan,
  plural,
  refusal,
  singleParent,
} from './plan';
import type { Kind, PlanContext, Planner } from './plan';

const switchArgs = async (context: PlanContext, name: string) => {
  const found = context.refs.refs.find((ref) => ref.name === name);

  if (found?.kind === 'branch') return { args: [name], branch: found };

  const remote = context.status.remotes.find((each) => name.startsWith(`${each}/`));
  const local = remote && name.slice(remote.length + 1);

  if (found?.kind === 'remote' && local) {
    const existing = localBranch(context.refs, local);

    return existing
      ? { args: [local], branch: existing }
      : { args: ['--track', name], creates: local };
  }

  const commit = await context.git.commitOf(name);

  return commit ? { args: ['--detach', commit] } : undefined;
};

export const checkout: Planner<Kind<'checkout'>> = async (context, { ref }) => {
  const summary = `Check out ${ref}`;
  const problem = operationBlocking(context.status);
  const target = await switchArgs(context, ref);

  if (problem) return refusal(summary, problem);

  if (!target) return refusal(summary, `There's nothing called ${ref}.`);

  if (target.branch?.current) {
    return refusal(summary, `${target.branch.name} is checked out already.`);
  }

  const elsewhere = checkedOutElsewhere(target.branch?.worktree);

  if (elsewhere) return refusal(summary, elsewhere);

  return plan({
    summary,
    details: [
      ...(target.creates ? [`Makes ${target.creates}, tracking ${ref}.`] : []),
      ...(target.args[0] === '--detach' ? ['HEAD is left detached, on no branch.'] : []),
    ],
    state: context.status.head ?? '',
    run: async () =>
      outcome(
        context,
        await context.git.run(['switch', ...target.args]),
        `Checked out ${target.creates ?? ref}.`,
      ),
  });
};

export const revert: Planner<Kind<'revert'>> = async (context, { commit }) => {
  const { git, status } = context;
  const short = commit.slice(0, 7);
  const summary = `Revert ${short} on ${status.branch ?? 'HEAD'}`;
  const problem = operationBlocking(status) ?? (dirty(status) ? DIRTY : undefined);

  if (problem) return refusal(summary, problem);

  const checked = await singleParent(git, commit);

  if ('error' in checked) {
    return refusal(
      summary,
      checked.error === 'merge'
        ? 'A merge commit can’t be reverted this way.'
        : `There's no commit ${short} here, or it has nothing before it.`,
    );
  }

  return plan({
    summary,
    conflicts: (await mergeConflicts(git, 'HEAD', checked.parent, commit))?.conflicts,
    undoable: true,
    state: status.head ?? '',
    run: async () => {
      const tagged = tag('revert', summary);

      return outcome(
        context,
        await git.run(['revert', '--no-edit', commit], { env: { ...tagged.env, ...NO_EDITOR } }),
        `Reverted ${short}.`,
        tagged.id,
      );
    },
  });
};

const KEEPS = {
  soft: 'Your changes and the commits’ changes stay staged.',
  mixed: 'Your changes and the commits’ changes stay in the files, unstaged.',
  hard: 'The files are set to that commit.',
} as const;

export const reset: Planner<Kind<'reset'>> = async (context, { to, mode }) => {
  const { git, status } = context;
  const branch = status.branch ?? 'HEAD';
  const summary = `Reset ${branch} to ${to.slice(0, 7)} (${mode})`;
  const problem = operationBlocking(status);
  const target = await git.commitOf(to);

  if (problem) return refusal(summary, problem);

  if (!target || !status.head) return refusal(summary, `There's no commit ${to.slice(0, 7)} here.`);

  if (target === status.head) return refusal(summary, `${branch} is there already.`);

  const leaving = await count(git, `${target}..HEAD`);

  const changed =
    status.staged.length + status.unstaged.filter((file) => file.change !== 'untracked').length;

  return plan({
    summary,
    details: [KEEPS[mode]],
    lost: [
      ...(leaving
        ? [
            `${plural(leaving, 'commit')} ${leaving === 1 ? 'leaves' : 'leave'} ${branch}, and Undo brings ${leaving === 1 ? 'it' : 'them'} back.`,
          ]
        : []),
      ...(mode === 'hard' && changed
        ? [
            `Uncommitted changes to ${plural(changed, 'file')} are thrown away, and Undo can’t bring them back.`,
          ]
        : []),
    ],
    undoable: true,
    destructive: true,
    state: `${status.head} ${target} ${changed}`,
    run: async () => {
      const tagged = tag(`reset-${mode}`, summary);

      return outcome(
        context,
        await git.run(['reset', `--${mode}`, target], { env: tagged.env }),
        `Reset ${branch} to ${to.slice(0, 7)}.`,
        tagged.id,
      );
    },
  });
};
