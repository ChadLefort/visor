import type { GitAction, GitActionResult, GitPreview, GitStatus } from '@visor/shared/git';

import type { RefEntry, RefMap } from '../refs';
import type { Git, GitResult } from '../run';
import { gitWords } from '../run';
import { readOperation } from '../status';

/** What a planner reads: the checkout, where it stands and its refs. */
export type PlanContext = {
  git: Git;
  status: GitStatus;
  refs: RefMap;
  /** The profile folder of the owner's push passes. */
  passes: string;
  /** Moves files, by absolute path, to the system's Trash. */
  trash: (paths: readonly string[]) => Promise<void>;
};

/**
 * One action worked out against the checkout as it is: what the preview says, and how to run it.
 * `state` is what a confirm is bound to besides the action, so a token stops working once it
 * changes. `destructive` actions run only with a confirm.
 */
export type Plan = Omit<GitPreview, 'confirm' | 'refused'> & {
  refused?: string;
  destructive: boolean;
  state: string;
  run: () => Promise<GitActionResult>;
};

export type Planner<A extends GitAction> = (context: PlanContext, action: A) => Promise<Plan>;

const nothing = async (): Promise<GitActionResult> => ({
  outcome: 'refused',
  reason: 'not-allowed',
  message: 'Nothing to do.',
});

/** A plan that can't run, saying why. */
export const refusal = (
  summary: string,
  refused: string,
  alternatives: Plan['alternatives'] = [],
): Plan => ({
  summary,
  refused,
  lost: [],
  details: [],
  undoable: false,
  destructive: false,
  state: '',
  alternatives,
  run: nothing,
});

export const plan = (fields: Pick<Plan, 'summary' | 'run'> & Partial<Plan>): Plan => ({
  lost: [],
  details: [],
  undoable: false,
  destructive: false,
  state: '',
  alternatives: [],
  ...fields,
});

/**
 * How a Git command that may stop on conflicts went: done, stopped with the operation waiting, or
 * failed in Git's own words, like a hook's refusal.
 */
export const outcome = async (
  context: PlanContext,
  result: GitResult,
  message: string,
  undo?: string,
): Promise<GitActionResult> => {
  if (result.ok) return { outcome: 'done', message, ...(undo ? { undo } : {}) };

  const status = await context.git.read(['diff', '--name-only', '-z', '--diff-filter=U']);
  const operation = await readOperation(context.git, status.split('\0').filter(Boolean));

  if (operation?.conflicts.length)
    return {
      outcome: 'stopped',
      message: `The ${operation.kind} stopped on ${operation.conflicts.length} conflicting ${operation.conflicts.length === 1 ? 'file' : 'files'}.`,
      operation,
    };

  const output = gitWords(result);

  return { outcome: 'failed', message: `Git refused: ${output.split('\n')[0]}`, output };
};

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** A local branch by name. */
export const localBranch = (refs: RefMap, name: string): RefEntry | undefined =>
  refs.refs.find((ref) => ref.kind === 'branch' && ref.name === name);

/** Whether a tracked file has changes, staged or not, that a rebase or rewrite would trip on. */
export const dirty = ({ staged, unstaged }: GitStatus) =>
  staged.length > 0 || unstaged.some((file) => file.change !== 'untracked');

export const isAncestor = async (git: Git, commit: string, of: string) =>
  (await git.run(['merge-base', '--is-ancestor', commit, of], { timeout: 15_000 })).ok;

export const count = async (git: Git, ...range: string[]) =>
  Number((await git.read(['rev-list', '--count', ...range, '--'])).trim());

/** Each commit in a range as "<short> <subject>", newest first, up to `limit`. */
export const commitLines = async (git: Git, range: string[], limit = 50) =>
  (await git.read(['log', `--max-count=${limit}`, '--format=%h %s', ...range, '--']))
    .split('\n')
    .filter(Boolean);

/**
 * The files a merge of two commits would stop on, read without touching the checkout, or undefined
 * when Git can't tell. `base` picks the merge base, as a cherry-pick does with its commit's parent.
 */
export const mergeConflicts = async (git: Git, ours: string, theirs: string, base?: string) => {
  const merged = await git.run(
    [
      'merge-tree',
      '--write-tree',
      '--name-only',
      '--no-messages',
      ...(base ? [`--merge-base=${base}`] : []),
      ours,
      theirs,
    ],
    { timeout: 30_000 },
  );

  const [tree, ...files] = merged.stdout.split('\n').filter(Boolean);

  if (merged.code === 0) return { tree, conflicts: [] };

  if (merged.code === 1) return { tree, conflicts: files };

  return undefined;
};

/** Moves a branch only if it's still where the plan found it. */
export const moveBranch = (git: Git, ref: string, to: string, from: string, message: string) =>
  git.run(['update-ref', '--create-reflog', '-m', message, ref, to, from], { timeout: 15_000 });
