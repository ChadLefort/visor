import { stat } from 'node:fs/promises';

import type {
  GitAction,
  GitActionRequest,
  GitActionResult,
  GitAsk,
  GitGraphQuery,
  GitOperation,
  GitPreview,
  GitTarget,
} from '@visor/shared/git';
import { RequestError } from '@visor/shared/responses';

import type { OwnerPrincipal } from '@/server/auth/principal';

import { authorsPage } from './authors';
import type { GitAvatars } from './avatars';
import { confirms, confirmToken } from './confirm';
import { readCommit, readCommitFile, readFileDiff } from './diffs';
import { readGraph } from './graph';
import { branchCreate, branchDelete } from './plans/branches';
import { commit, discard, stage, unstage } from './plans/changes';
import { checkout, reset, revert } from './plans/head';
import { cherryPick, fastForward, merge, rebase, rewrite } from './plans/history';
import { abortOperation, continueOperation } from './plans/operation';
import type { Plan, PlanContext, Planner } from './plans/plan';
import { pull, push } from './plans/remote';
import { runUndo } from './plans/undo';
import { readUndo } from './reflog';
import { readRefs, refsPage } from './refs';
import { resolveCommits } from './resolve';
import { gitIn } from './run';
import { readStatus } from './status';

/** A checkout the panel works on, and the conversation it belongs to, when one does. */
export type GitCheckout = { path: string; key?: string };

export type GitDependencies = {
  /** The checkout a conversation key or a Code folder names; throws for one that names none. */
  checkoutOf: (target: GitTarget) => Promise<GitCheckout>;
  /** Conversations whose agent is working in the checkout now. */
  agentsIn: (checkout: string) => Promise<string[]>;
  /**
   * Sends the conversation the prompt, or starts the owner a chat in the checkout when it has none,
   * and gives its key.
   */
  ask: (checkout: GitCheckout, prompt: string, owner: OwnerPrincipal) => Promise<string>;
  /** The profile folder of the owner's push passes. */
  passes: string;
  /** Moves files, by absolute path, to the system's Trash. */
  trash: (paths: readonly string[]) => Promise<void>;
  /** Authors' pictures, which the panel's answers carry and its avatar route serves. */
  avatars: GitAvatars;
};

const PLANNERS: { [K in GitAction['kind']]: Planner<Extract<GitAction, { kind: K }>> } = {
  stage,
  unstage,
  discard,
  commit,
  pull,
  push,
  rebase,
  merge,
  'fast-forward': fastForward,
  'cherry-pick': cherryPick,
  rewrite,
  'branch-create': branchCreate,
  'branch-delete': branchDelete,
  checkout,
  revert,
  reset,
  continue: continueOperation,
  abort: abortOperation,
};

const planFor = <A extends GitAction>(context: PlanContext, action: A): Promise<Plan> =>
  (PLANNERS[action.kind] as Planner<A>)(context, action);

// What a confirm vouches for: this action, here, against the state its preview read.
const subjectOf = (checkout: string, action: GitAction, plan: Plan) =>
  JSON.stringify([checkout, action, plan.state, plan.lost]);

const agentsWorking = (agents: string[]): GitActionResult => ({
  outcome: 'refused',
  reason: 'agent-running',
  message: `Visor is working in this checkout (${agents.join(', ')}), so this waits until it stops.`,
});

const exists = (path: string) =>
  stat(path).then(
    (found) => found.isDirectory(),
    () => false,
  );

const opener = (dependencies: GitDependencies) => async (target: GitTarget) => {
  const checkout = await dependencies.checkoutOf(target);

  // Git run in a folder that's gone fails like a slow or broken Git, which is worth retrying; this isn't.
  if (!(await exists(checkout.path)))
    throw new RequestError('not-found', 'This checkout is gone. Its folder was moved or deleted.');

  return { checkout, git: gitIn(checkout.path) };
};

// What a planner reads, for an action on the target's checkout.
const contextOf = async (dependencies: GitDependencies, target: GitTarget) => {
  const { checkout, git } = await opener(dependencies)(target);

  const [status, refs] = await Promise.all([
    readStatus(git, await dependencies.agentsIn(checkout.path)),
    readRefs(git),
  ]);

  return {
    checkout,
    context: {
      git,
      status,
      refs,
      passes: dependencies.passes,
      trash: dependencies.trash,
    } satisfies PlanContext,
  };
};

// Branches other worktrees have checked out, which undo leaves alone.
const elsewhere = (refs: PlanContext['refs']) =>
  new Map(refs.refs.flatMap((ref) => (ref.worktree ? [[ref.ref, ref.worktree] as const] : [])));

const createReads = (dependencies: GitDependencies) => {
  const open = opener(dependencies);

  return {
    status: async (target: GitTarget) => {
      const { checkout, git } = await open(target);

      return readStatus(git, await dependencies.agentsIn(checkout.path));
    },
    file: async (target: GitTarget, path: string, side: 'staged' | 'unstaged') =>
      readFileDiff((await open(target)).git, path, side),
    graph: async (target: GitTarget, query: GitGraphQuery) => {
      const { git } = await open(target);
      const page = await readGraph(git, query);

      const picture = await dependencies.avatars.pictures(
        git,
        page.rows.map(({ author, id }) => ({ ...author, commit: id })),
      );

      return { ...page, rows: page.rows.map((row) => ({ ...row, author: picture(row.author) })) };
    },
    refs: async (target: GitTarget, query: Parameters<typeof refsPage>[2]) => {
      const { git } = await open(target);

      return refsPage(git, await readRefs(git), query);
    },
    authors: async (target: GitTarget, query: Parameters<typeof authorsPage>[2]) => {
      const { git } = await open(target);

      const page = await authorsPage(git, await readRefs(git), query);
      const picture = await dependencies.avatars.pictures(git, page.authors);

      return {
        ...page,
        authors: page.authors.map(({ commits, ...author }) => ({ ...picture(author), commits })),
      };
    },
    commit: async (target: GitTarget, id: string) => {
      const { git } = await open(target);
      const commit = await readCommit(git, id);

      const picture = await dependencies.avatars.pictures(git, [
        { ...commit.author, commit: commit.id },
      ]);

      return { ...commit, author: picture(commit.author) };
    },
    avatar: (key: string) => dependencies.avatars.image(key),
    resolve: async (target: GitTarget, hashes: readonly string[]) =>
      resolveCommits((await open(target)).git, hashes),
    commitFile: async (target: GitTarget, id: string, path: string) =>
      readCommitFile((await open(target)).git, id, path),
    undoList: async (target: GitTarget) => {
      const { context } = await contextOf(dependencies, target);
      const entries = await readUndo(context.git, elsewhere(context.refs));

      return { entries: entries.map(({ kind: _kind, ...entry }) => entry) };
    },
  };
};

const preview = async (
  dependencies: GitDependencies,
  target: GitTarget,
  action: GitAction,
): Promise<GitPreview> => {
  const { checkout, context } = await contextOf(dependencies, target);
  const plan = await planFor(context, action);
  const { summary, refused, lost, details, conflicts, undoable, alternatives } = plan;

  return {
    summary,
    ...(refused ? { refused } : {}),
    lost,
    details,
    ...(conflicts ? { conflicts } : {}),
    undoable,
    alternatives,
    ...(plan.destructive && !refused
      ? { confirm: confirmToken(subjectOf(checkout.path, action, plan)) }
      : {}),
  };
};

const act = async (
  dependencies: GitDependencies,
  target: GitTarget,
  { action, confirm, override }: GitActionRequest,
): Promise<GitActionResult> => {
  const { checkout, context } = await contextOf(dependencies, target);

  if (context.status.agents.length && !override) return agentsWorking(context.status.agents);

  const plan = await planFor(context, action);

  if (plan.refused) return { outcome: 'refused', reason: 'not-allowed', message: plan.refused };

  if (plan.destructive && !confirm)
    return {
      outcome: 'refused',
      reason: 'confirm',
      message: `Preview it first: ${(plan.lost.join('; ') || plan.summary).replace(/\.$/, '')}.`,
    };

  if (plan.destructive && !confirms(confirm, subjectOf(checkout.path, action, plan)))
    return {
      outcome: 'refused',
      reason: 'changed',
      message: 'The checkout changed since the preview. Preview it again.',
    };

  return plan.run();
};

const undo = async (
  dependencies: GitDependencies,
  target: GitTarget,
  { id, override }: { id: string; override: boolean },
): Promise<GitActionResult> => {
  const { context } = await contextOf(dependencies, target);

  if (context.status.agents.length && !override) return agentsWorking(context.status.agents);

  const entry = (await readUndo(context.git, elsewhere(context.refs))).find(
    (each) => each.id === id,
  );

  if (!entry)
    return {
      outcome: 'refused',
      reason: 'changed',
      message: "That change can't be undone any more.",
    };

  return runUndo(context, entry);
};

// A commit by its short id and subject, as the owner sees it in the history.
const explaining = async (git: PlanContext['git'], id: string) => {
  const [short = id.slice(0, 7), subject = ''] = (
    await git.read(['show', '--no-patch', '--format=%h%x00%s', id])
  )
    .trim()
    .split('\0');

  return `Explain commit ${short} ${subject}`.trim();
};

const PROMPTS = {
  commit: () =>
    'Commit the changes in this checkout with a clear message. Leave out anything that looks unfinished, and say what you left.',
  resolve: (operation: GitOperation | null) => {
    const kind = operation?.kind ?? 'merge';
    const onto = operation?.onto ? ` of ${operation.onto}` : '';
    const files = operation?.conflicts.join(', ') || 'some files';

    return `The ${kind}${onto} in this checkout stopped on conflicts in ${files}. Resolve them, keeping both sides' intent, stage the files, and continue the ${kind}.`;
  },
};

/** The Git panel: reads, previews, actions and undo on one checkout at a time. */
export const createGit = (dependencies: GitDependencies) => ({
  ...createReads(dependencies),
  preview: (target: GitTarget, action: GitAction) => preview(dependencies, target, action),
  action: (target: GitTarget, request: GitActionRequest) => act(dependencies, target, request),
  undo: (target: GitTarget, request: { id: string; override: boolean }) =>
    undo(dependencies, target, request),
  ask: async (target: GitTarget, asked: GitAsk, owner: OwnerPrincipal) => {
    const { checkout, context } = await contextOf(dependencies, target);

    const prompt =
      asked.intent === 'explain'
        ? await explaining(context.git, asked.commit)
        : PROMPTS[asked.intent](context.status.operation);

    return { key: await dependencies.ask(checkout, prompt, owner) };
  },
});

export type GitService = ReturnType<typeof createGit>;
