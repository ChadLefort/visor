import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { GitAction } from '@visor/shared/git';

import { tag } from '../reflog';
import type { RefEntry } from '../refs';
import type { GitResult } from '../run';
import {
  count,
  dirty,
  isAncestor,
  localBranch,
  mergeConflicts,
  moveBranch,
  outcome,
  type Plan,
  plan,
  type PlanContext,
  type Planner,
  plural,
  refusal,
} from './plan';

type Kind<K extends GitAction['kind']> = Extract<GitAction, { kind: K }>;

const stashing = ({ autostash }: { autostash?: boolean | undefined }) =>
  autostash ? ['--autostash'] : [];

// Rebase and rewrite replay commits through the editor only when told to; these keep Git's own
// messages without one.
export const NO_EDITOR = { GIT_EDITOR: 'true' };

export const DIRTY = 'Commit or discard the changes to tracked files first.';

const STASHED = 'Your changes to tracked files are stashed first and put back after.';

const where = (branch: RefEntry) =>
  branch.worktree ? `It's checked out in ${branch.worktree}.` : undefined;

type Replay = Kind<'rebase'> | Kind<'rewrite'>;

// Whether the branch can change history here: it must be the checked-out one, with nothing waiting,
// and changed tracked files only when they're to be stashed around it.
const checkedOutProblem = ({ status }: PlanContext, action: Replay) => {
  if (!status.branch) return 'Check out a branch first.';

  if (status.operation) return `Finish or abort the ${status.operation.kind} first.`;

  return dirty(status) && !action.autostash ? DIRTY : undefined;
};

// A replay refused for changed files can stash them around itself instead.
const refuseReplay = (action: Replay, summary: string, problem: string) =>
  refusal(
    summary,
    problem,
    problem === DIRTY
      ? [{ label: 'Stash, rebase, restore', action: { ...action, autostash: true } }]
      : [],
  );

// How a replay went. Putting the stash back can conflict after the replay itself finished: Git then
// keeps the stash and leaves the files conflicted, and the replay still undoes.
const replayOutcome = async (
  context: PlanContext,
  result: GitResult,
  done: string,
  undo: string,
) => {
  const finished = await outcome(context, result, done, undo);

  if (finished.outcome !== 'done') return finished;

  const conflicted = (await context.git.read(['diff', '--name-only', '-z', '--diff-filter=U']))
    .split('\0')
    .filter(Boolean);

  return conflicted.length
    ? {
        ...finished,
        message: `${done} Putting your changes back conflicted in ${conflicted.join(', ')}; they're kept in the stash.`,
      }
    : finished;
};

// Commits the branch already pushed that a rewrite would give new ids.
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

  // Nothing to rebase comes first, so a dirty checkout isn't asked to stash for a rebase that's a no-op.
  if (await isAncestor(git, target, 'HEAD'))
    return refusal(summary, `${branch} already has everything on ${onto}.`);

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

// A branch no worktree has checked out moves by ref, once its new commit is made without one.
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

    if (!to)
      return {
        outcome: 'refused' as const,
        reason: 'changed' as const,
        message: 'The branches moved since the preview.',
      };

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

  if (!branch || !target)
    return refusal(
      `Fast-forward ${name} to ${to}`,
      `There's nothing called ${branch ? to : name}.`,
    );

  const elsewhere = where(branch);

  if (elsewhere) return refusal(`Fast-forward ${name} to ${to}`, elsewhere);

  if (!(await isAncestor(context.git, branch.target, target)))
    return refusal(
      `Fast-forward ${name} to ${to}`,
      `${name} has commits ${to} doesn't, so it can't fast-forward.`,
      [{ label: `Merge ${to} into ${name}`, action: { kind: 'merge', branch: to, into: name } }],
    );

  return fastForwardPlan(
    context,
    branch,
    target,
    to,
    await count(context.git, `${branch.target}..${target}`),
  );
};

export const merge: Planner<Kind<'merge'>> = async (context, { branch: name, into }) => {
  const { git } = context;
  const target = localBranch(context.refs, into);
  const incoming = await git.commitOf(name);
  const summary = `Merge ${name} into ${into}`;

  if (!target || !incoming)
    return refusal(summary, `There's nothing called ${target ? name : into}.`);

  const elsewhere = where(target);

  if (elsewhere) return refusal(summary, elsewhere);

  if (await isAncestor(git, incoming, target.target))
    return refusal(summary, `${into} already has everything on ${name}.`);

  if (await isAncestor(git, target.target, incoming))
    return fastForwardPlan(
      context,
      target,
      incoming,
      name,
      await count(git, `${target.target}..${incoming}`),
    );

  const merged = await mergeConflicts(git, target.target, incoming);
  const conflicts = merged?.conflicts;

  if (!target.current && (!merged || conflicts?.length))
    return refusal(
      summary,
      `It stops on conflicts in ${conflicts?.join(', ') || 'some files'}. Check out ${into} to resolve them.`,
    );

  if (target.current && context.status.operation)
    return refusal(summary, `Finish or abort the ${context.status.operation.kind} first.`);

  const message = `Merge branch '${name}' into ${into}`;

  return plan({
    summary,
    conflicts,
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

// A commit's message and author, for its copy on another branch.
const copyOf = async (context: PlanContext, commit: string, onto: string) => {
  const [parent, name, email, date, ...body] = (
    await context.git.read(['log', '-1', '--format=%P%x1f%an%x1f%ae%x1f%aI%x1f%B', commit])
  ).split('\x1f');

  const merged = await mergeConflicts(context.git, onto, commit, parent);

  if (!merged || merged.conflicts.length) return { conflicts: merged?.conflicts ?? [] };

  const made = await context.git.read(['commit-tree', merged.tree, '-p', onto, '-F', '-'], {
    input: body.join('\x1f'),
    env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date },
  });

  return { commit: made.trim(), conflicts: [] };
};

// Copies the commits one by one onto the branch's tip without a checkout, as cherry-pick would.
const copyAll = async (context: PlanContext, commits: string[], onto: string) => {
  let tip = onto;

  for (const commit of commits) {
    const copied = await copyOf(context, commit, tip);

    if (!copied.commit) return { conflicts: copied.conflicts };

    tip = copied.commit;
  }

  return { tip, conflicts: [] };
};

export const cherryPick: Planner<Kind<'cherry-pick'>> = async (context, { commits, onto }) => {
  const { git } = context;
  const target = localBranch(context.refs, onto);
  const summary = `Copy ${plural(commits.length, 'commit')} onto ${onto}`;

  if (!target) return refusal(summary, `There's no branch called ${onto}.`);

  const elsewhere = where(target);

  if (elsewhere) return refusal(summary, elsewhere);

  for (const commit of commits) {
    const parents = (
      await git.run(['rev-list', '--parents', '-n', '1', commit], { timeout: 15_000 })
    ).stdout
      .trim()
      .split(' ');

    if (parents.length < 2)
      return refusal(summary, `There's no commit ${commit.slice(0, 7)} here.`);

    if (parents.length > 2) return refusal(summary, 'A merge commit can’t be copied this way.');
  }

  const copied = target.current ? undefined : await copyAll(context, commits, target.target);

  if (copied?.conflicts.length)
    return refusal(
      summary,
      `It stops on conflicts in ${copied.conflicts.join(', ')}. Check out ${onto} to resolve them.`,
    );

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
      : moveElsewhere(
          context,
          target,
          summary,
          async () => (await copyAll(context, commits, target.target)).tip,
        ),
  });
};

const STEP_WORDS = { squash: 'squash', fixup: 'fix up' } as const;

export const rewrite: Planner<Kind<'rewrite'>> = async (context, action) => {
  const { base, steps } = action;
  const { git, status } = context;
  const branch = status.branch ?? 'HEAD';
  const summary = `Rewrite ${plural(steps.length, 'commit')} of ${branch}`;
  const problem = checkedOutProblem(context, action);

  if (problem) return refuseReplay(action, summary, problem);

  const listed = (
    await git.run(['rev-list', '--reverse', '--parents', `${base}..HEAD`], { timeout: 15_000 })
  ).stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(' '));

  const named = new Set(steps.map((step) => step.commit));

  if (listed.length !== steps.length || listed.some(([commit]) => !named.has(commit)))
    return refusal(summary, `Name each of ${branch}'s commits after ${base.slice(0, 7)} once.`);

  if (listed.some((parents) => parents.length > 2))
    return refusal(summary, 'A branch with merges can’t be rewritten here.');

  if (steps[0].step !== 'pick')
    return refusal(summary, 'The first commit has nothing before it to join.');

  const joined = steps.filter((step) => step.step !== 'pick');
  const lost = await pushedAmong(context, base);

  return plan({
    summary: joined.length
      ? `${summary}: ${joined.map((step) => `${STEP_WORDS[step.step as keyof typeof STEP_WORDS]} ${step.commit.slice(0, 7)}`).join(', ')}`
      : `Reorder ${plural(steps.length, 'commit')} of ${branch}`,
    details: action.autostash ? [STASHED] : [],
    undoable: true,
    destructive: lost.length > 0,
    lost,
    state: `${status.head}`,
    run: async () => {
      const folder = await mkdtemp(join(tmpdir(), 'visor-rewrite-'));
      const todo = join(folder, 'todo');

      try {
        await writeFile(todo, steps.map((step) => `${step.step} ${step.commit}\n`).join(''));

        const tagged = tag('rewrite', summary);

        const result = await git.run(
          ['rebase', '--interactive', '--no-autosquash', ...stashing(action), base],
          {
            env: {
              ...tagged.env,
              ...NO_EDITOR,
              GIT_SEQUENCE_EDITOR: `cp '${todo.replaceAll("'", "'\\''")}'`,
            },
          },
        );

        return replayOutcome(context, result, `Rewrote ${branch}.`, tagged.id);
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  });
};
