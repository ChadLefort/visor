import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { tag } from '../reflog';
import { checkedOutElsewhere } from '../refs';
import type { RefEntry } from '../refs';
import { READ_TIMEOUT_MS } from '../run';
import type { Git, GitResult } from '../run';
import {
  count,
  DIRTY,
  dirty,
  isAncestor,
  localBranch,
  mergeConflicts,
  moveBranch,
  NO_EDITOR,
  operationBlocking,
  outcome,
  plan,
  plural,
  refusal,
  singleParent,
  unmergedFiles,
} from './plan';
import type { Kind, Plan, PlanContext, Planner } from './plan';

const stashing = ({ autostash }: { autostash?: boolean | undefined }) =>
  autostash ? ['--autostash'] : [];

const STASHED = 'Your changes to tracked files are stashed first and put back after.';

type Replay = Kind<'rebase'> | Kind<'rewrite'>;

const checkedOutProblem = ({ status }: PlanContext, action: Replay) => {
  if (!status.branch) return 'Check out a branch first.';

  return operationBlocking(status) ?? (dirty(status) && !action.autostash ? DIRTY : undefined);
};

const refuseReplay = (action: Replay, summary: string, problem: string) =>
  refusal(
    summary,
    problem,
    problem === DIRTY
      ? [{ label: 'Stash, rebase, restore', action: { ...action, autostash: true } }]
      : [],
  );

// Git exits 0 after a rebase even when popping --autostash conflicts, leaving files unmerged.
const replayOutcome = async (
  context: PlanContext,
  result: GitResult,
  done: string,
  undo: string,
) => {
  const finished = await outcome(context, result, done, undo);

  if (finished.outcome !== 'done') return finished;

  const conflicted = await unmergedFiles(context.git);

  return conflicted.length
    ? {
        ...finished,
        message: `${done} Putting your changes back conflicted in ${conflicted.join(', ')}; they're kept in the stash.`,
      }
    : finished;
};

const pushedAmong = async (context: PlanContext, base: string) => {
  const { upstream } = context.status;

  if (!upstream) return [];

  const pushed =
    (await count(context.git, `${base}..HEAD`)) -
    (await count(context.git, `${base}..HEAD`, `^${upstream.name}`));

  return pushed
    ? [
        `${plural(pushed, 'pushed commit')} ${pushed === 1 ? 'gets a new id' : 'get new ids'}, so ${upstream.name} will need a push with force.`,
      ]
    : [];
};

export const rebase: Planner<Kind<'rebase'>> = async (context, action) => {
  const { onto } = action;
  const { git, status } = context;
  const branch = status.branch ?? 'HEAD';
  const target = await git.commitOf(onto);
  const problem = checkedOutProblem(context, action);

  if (!target) return refusal(`Rebase ${branch} onto ${onto}`, `There's nothing called ${onto}.`);

  const commits = await count(git, `${target}..HEAD`);
  const summary = `Rebase ${branch} (${plural(commits, 'commit')}) onto ${onto}`;

  // Check for a no-op rebase first so a dirty checkout isn't asked to stash unnecessarily.
  if (await isAncestor(git, target, 'HEAD')) {
    return refusal(summary, `${branch} already has everything on ${onto}.`);
  }

  if (problem) return refuseReplay(action, summary, problem);

  const lost = await pushedAmong(context, target);

  return plan({
    summary,
    conflicts: (await mergeConflicts(git, target, 'HEAD'))?.conflicts,
    details: action.autostash ? [STASHED] : [],
    undoable: true,
    destructive: lost.length > 0,
    lost,
    state: `${status.head} ${target}`,
    run: async () => {
      const tagged = tag('rebase', summary);

      const result = await git.run(['rebase', ...stashing(action), target], {
        env: { ...tagged.env, ...NO_EDITOR },
      });

      return replayOutcome(context, result, `Rebased ${branch} onto ${onto}.`, tagged.id);
    },
  });
};

const moveElsewhere =
  (
    context: PlanContext,
    branch: RefEntry,
    summary: string,
    next: () => Promise<string | undefined>,
  ) =>
  async () => {
    const tagged = tag('move', summary);
    const to = await next();

    if (!to) {
      return {
        outcome: 'refused' as const,
        reason: 'changed' as const,
        message: 'The branches moved since the preview.',
      };
    }

    const moved = await moveBranch(context.git, branch.ref, to, branch.target, tagged.message);

    return outcome(context, moved, `${summary}.`, tagged.id);
  };

const fastForwardPlan = (
  context: PlanContext,
  branch: RefEntry,
  target: string,
  to: string,
  commits: number,
): Plan => {
  const summary = `Fast-forward ${branch.name} by ${plural(commits, 'commit')} to ${to}`;
  const tagged = () => tag('fast-forward', summary);

  return plan({
    summary,
    undoable: true,
    state: `${branch.target} ${target}`,
    run: branch.current
      ? async () => {
          const { id, env } = tagged();

          return outcome(
            context,
            await context.git.run(['merge', '--ff-only', target], { env }),
            `${summary}.`,
            id,
          );
        }
      : moveElsewhere(context, branch, summary, async () => target),
  });
};

export const fastForward: Planner<Kind<'fast-forward'>> = async (context, { branch: name, to }) => {
  const branch = localBranch(context.refs, name);
  const target = await context.git.commitOf(to);

  if (!branch || !target) {
    return refusal(
      `Fast-forward ${name} to ${to}`,
      `There's nothing called ${branch ? to : name}.`,
    );
  }

  const elsewhere = checkedOutElsewhere(branch.worktree);

  if (elsewhere) return refusal(`Fast-forward ${name} to ${to}`, elsewhere);

  if (!(await isAncestor(context.git, branch.target, target))) {
    return refusal(
      `Fast-forward ${name} to ${to}`,
      `${name} has commits ${to} doesn't, so it can't fast-forward.`,
      [{ label: `Merge ${to} into ${name}`, action: { kind: 'merge', branch: to, into: name } }],
    );
  }

  return fastForwardPlan(
    context,
    branch,
    target,
    to,
    await count(context.git, `${branch.target}..${target}`),
  );
};

type Incoming = {
  name: string;
  incoming: string;
  merged: Awaited<ReturnType<typeof mergeConflicts>>;
};

const mergePlan = (
  context: PlanContext,
  target: RefEntry,
  { name, incoming, merged }: Incoming,
): Plan => {
  const { git } = context;
  const into = target.name;
  const summary = `Merge ${name} into ${into}`;
  const message = `Merge branch '${name}' into ${into}`;

  return plan({
    summary,
    conflicts: merged?.conflicts,
    undoable: true,
    state: `${target.target} ${incoming}`,
    run: target.current
      ? async () => {
          const tagged = tag('merge', summary);

          const result = await git.run(['merge', '--no-edit', '-m', message, incoming], {
            env: tagged.env,
          });

          return outcome(context, result, `Merged ${name} into ${into}.`, tagged.id);
        }
      : moveElsewhere(context, target, summary, async () =>
          merged
            ? (
                await git.read([
                  'commit-tree',
                  merged.tree,
                  '-p',
                  target.target,
                  '-p',
                  incoming,
                  '-m',
                  message,
                ])
              ).trim()
            : undefined,
        ),
  });
};

export const merge: Planner<Kind<'merge'>> = async (context, { branch: name, into }) => {
  const { git } = context;
  const target = localBranch(context.refs, into);
  const incoming = await git.commitOf(name);
  const summary = `Merge ${name} into ${into}`;

  if (!target || !incoming) {
    return refusal(summary, `There's nothing called ${target ? name : into}.`);
  }

  const elsewhere = checkedOutElsewhere(target.worktree);

  if (elsewhere) return refusal(summary, elsewhere);

  if (await isAncestor(git, incoming, target.target)) {
    return refusal(summary, `${into} already has everything on ${name}.`);
  }

  if (await isAncestor(git, target.target, incoming)) {
    return fastForwardPlan(
      context,
      target,
      incoming,
      name,
      await count(git, `${target.target}..${incoming}`),
    );
  }

  const merged = await mergeConflicts(git, target.target, incoming);
  const conflicts = merged?.conflicts;

  if (!target.current && (!merged || conflicts?.length)) {
    return refusal(
      summary,
      `It stops on conflicts in ${conflicts?.join(', ') || 'some files'}. Check out ${into} to resolve them.`,
    );
  }

  const blocking = target.current ? operationBlocking(context.status) : undefined;

  if (blocking) return refusal(summary, blocking);

  return mergePlan(context, target, { name, incoming, merged });
};

type PlannedCopy = { commit: string; tree: string };

const planCopies = async (
  git: Git,
  commits: readonly string[],
  parents: readonly string[],
  onto: string,
) => {
  let base = onto;
  const planned: PlannedCopy[] = [];

  for (const [index, commit] of commits.entries()) {
    const merged = await mergeConflicts(git, base, commit, parents[index]);

    if (!merged || merged.conflicts.length) return { conflicts: merged?.conflicts ?? [] };

    planned.push({ commit, tree: merged.tree });
    base = merged.tree;
  }

  return { planned, conflicts: [] };
};

const commitCopies = async (git: Git, planned: readonly PlannedCopy[], onto: string) => {
  let tip = onto;

  for (const { commit, tree } of planned) {
    const [name, email, date, ...body] = (
      await git.read(['log', '-1', '--format=%an%x1f%ae%x1f%aI%x1f%B', commit])
    ).split('\u001f');

    tip = (
      await git.read(['commit-tree', tree, '-p', tip, '-F', '-'], {
        input: body.join('\u001f'),
        env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date },
      })
    ).trim();
  }

  return tip;
};

export const cherryPick: Planner<Kind<'cherry-pick'>> = async (context, { commits, onto }) => {
  const { git } = context;
  const target = localBranch(context.refs, onto);
  const summary = `Copy ${plural(commits.length, 'commit')} onto ${onto}`;

  if (!target) return refusal(summary, `There's no branch called ${onto}.`);

  const elsewhere = checkedOutElsewhere(target.worktree);

  if (elsewhere) return refusal(summary, elsewhere);

  const parents: string[] = [];

  for (const commit of commits) {
    const checked = await singleParent(git, commit);

    if ('error' in checked) {
      return refusal(
        summary,
        checked.error === 'merge'
          ? 'A merge commit can’t be copied this way.'
          : `There's no commit ${commit.slice(0, 7)} here.`,
      );
    }

    parents.push(checked.parent);
  }

  const copied = target.current
    ? undefined
    : await planCopies(git, commits, parents, target.target);

  if (copied && !copied.planned) {
    return refusal(
      summary,
      `It stops on conflicts in ${copied.conflicts.join(', ') || 'some files'}. Check out ${onto} to resolve them.`,
    );
  }

  return plan({
    summary,
    undoable: true,
    state: target.target,
    run: target.current
      ? async () => {
          const tagged = tag('cherry-pick', summary);

          return outcome(
            context,
            await git.run(['cherry-pick', ...commits], { env: { ...tagged.env, ...NO_EDITOR } }),
            `${summary}.`,
            tagged.id,
          );
        }
      : moveElsewhere(context, target, summary, async () =>
          copied?.planned ? commitCopies(git, copied.planned, target.target) : undefined,
        ),
  });
};

const STEP_WORDS = { squash: 'squash', fixup: 'fix up' } as const;

const runRewrite = async (context: PlanContext, action: Kind<'rewrite'>, summary: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-rewrite-'));
  const todo = join(directory, 'todo');

  try {
    await writeFile(todo, action.steps.map((step) => `${step.step} ${step.commit}\n`).join(''));

    const tagged = tag('rewrite', summary);

    const result = await context.git.run(
      ['rebase', '--interactive', '--no-autosquash', ...stashing(action), action.base],
      {
        env: {
          ...tagged.env,
          ...NO_EDITOR,
          GIT_SEQUENCE_EDITOR: `cp ${singleQuote(todo)}`,
        },
      },
    );

    return await replayOutcome(
      context,
      result,
      `Rewrote ${context.status.branch ?? 'HEAD'}.`,
      tagged.id,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

export const rewrite: Planner<Kind<'rewrite'>> = async (context, action) => {
  const { base, steps } = action;
  const { git, status } = context;
  const branch = status.branch ?? 'HEAD';
  const summary = `Rewrite ${plural(steps.length, 'commit')} of ${branch}`;
  const problem = checkedOutProblem(context, action);

  if (problem) return refuseReplay(action, summary, problem);

  const listed = (
    await git.run(['rev-list', '--reverse', '--parents', `${base}..HEAD`], {
      timeout: READ_TIMEOUT_MS,
    })
  ).stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(' '));

  const named = new Set(steps.map((step) => step.commit));

  if (listed.length !== steps.length || listed.some(([commit]) => !named.has(commit))) {
    return refusal(summary, `Name each of ${branch}'s commits after ${base.slice(0, 7)} once.`);
  }

  if (listed.some((parents) => parents.length > 2)) {
    return refusal(summary, 'A branch with merges can’t be rewritten here.');
  }

  if (steps[0].step !== 'pick') {
    return refusal(summary, 'The first commit has nothing before it to join.');
  }

  const joined = steps.flatMap((step) =>
    step.step === 'pick' ? [] : [`${STEP_WORDS[step.step]} ${step.commit.slice(0, 7)}`],
  );

  const lost = await pushedAmong(context, base);

  return plan({
    summary: joined.length
      ? `${summary}: ${joined.join(', ')}`
      : `Reorder ${plural(steps.length, 'commit')} of ${branch}`,
    details: action.autostash ? [STASHED] : [],
    undoable: true,
    destructive: lost.length > 0,
    lost,
    state: `${status.head}`,
    run: () => runRewrite(context, action, summary),
  });
};
