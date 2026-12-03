import type { GitAction, GitActionResult, GitPreview, GitStatus } from '@visor/shared/git/git';

import type { RefEntry, RefMap } from '../refs';
import { gitWords, READ_TIMEOUT_MS } from '../run';
import type { Git, GitResult } from '../run';
import { readOperation } from '../status';

export type Kind<K extends GitAction['kind']> = Extract<GitAction, { kind: K }>;

// Keeps Git's default messages during rebase, revert, cherry-pick and continue without opening an editor.
export const NO_EDITOR = { GIT_EDITOR: 'true' };

export const DIRTY = 'Commit or discard the changes to tracked files first.';

export const operationBlocking = (status: GitStatus) =>
  status.operation ? `Finish or abort the ${status.operation.kind} first.` : undefined;

export type PlanContext = {
  git: Git;
  status: GitStatus;
  refs: RefMap;
  passes: string;
  trash: (paths: readonly string[]) => Promise<void>;
};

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

export const unmergedFiles = async (git: Git) =>
  (await git.read(['diff', '--name-only', '-z', '--diff-filter=U'])).split('\0').filter(Boolean);

export const outcome = async (
  context: PlanContext,
  result: GitResult,
  message: string,
  undo?: string,
): Promise<GitActionResult> => {
  if (result.ok) return { outcome: 'done', message, ...(undo ? { undo } : {}) };

  const operation = await readOperation(context.git, await unmergedFiles(context.git));

  if (operation?.conflicts.length) {
    return {
      outcome: 'stopped',
      message: `The ${operation.kind} stopped on ${operation.conflicts.length} conflicting ${operation.conflicts.length === 1 ? 'file' : 'files'}.`,
      operation,
    };
  }

  const output = gitWords(result);

  return { outcome: 'failed', message: `Git refused: ${output.split('\n')[0]}`, output };
};

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

export const localBranch = (refs: RefMap, name: string): RefEntry | undefined =>
  refs.refs.find((ref) => ref.kind === 'branch' && ref.name === name);

export const dirty = ({ staged, unstaged }: GitStatus) =>
  staged.length > 0 || unstaged.some((file) => file.change !== 'untracked');

export const isAncestor = async (git: Git, commit: string, of: string) =>
  (await git.run(['merge-base', '--is-ancestor', commit, of], { timeout: READ_TIMEOUT_MS })).ok;

export const count = async (git: Git, ...range: string[]) =>
  Number((await git.read(['rev-list', '--count', ...range, '--'])).trim());

const COMMIT_LINES_LIMIT = 50;

export const commitLines = async (git: Git, range: string[]) =>
  (await git.read(['log', `--max-count=${COMMIT_LINES_LIMIT}`, '--format=%h %s', ...range, '--']))
    .split('\n')
    .filter(Boolean);

export const singleParent = async (git: Git, commit: string) => {
  const result = await git.run(['rev-list', '--parents', '-n', '1', commit], {
    timeout: READ_TIMEOUT_MS,
  });

  if (!result.ok) return { error: 'missing' as const };

  const parents = result.stdout.trim().split(' ');

  if (parents.length < 2) return { error: 'root' as const };

  if (parents.length > 2) return { error: 'merge' as const };

  return { parent: parents[1] };
};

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

export const moveBranch = (git: Git, ref: string, to: string, from: string, message: string) =>
  git.run(['update-ref', '--create-reflog', '-m', message, ref, to, from], {
    timeout: READ_TIMEOUT_MS,
  });
