import { stat } from 'node:fs/promises';

import type {
  GitAction,
  GitActionRequest,
  GitActionResult,
  GitAsk,
  GitCommitMessageRequest,
  GitGraphQuery,
  GitOperation,
  GitPreview,
  GitTarget,
} from '@visor/shared/git/git';
import { RequestError } from '@visor/shared/responses';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { createPromiseCache } from '~/server/cache/promises';

import { createAuthorsReader } from './authors';
import type { AuthorsReader } from './authors';
import type { GitAvatars } from './avatars';
import { generateCommitMessage } from './commit-message';
import type { CommitMessageComplete } from './commit-message';
import { confirms, confirmToken } from './confirm';
import { readCommit, readCommitFile, readFileDiff } from './diffs';
import { createGraphReader } from './graph';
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

export type GitCheckout = { path: string; key?: string };

export type GitDependencies = {
  checkoutOf: (target: GitTarget) => Promise<GitCheckout>;
  agentsIn: (checkout: string) => Promise<string[]>;
  ask: (checkout: GitCheckout, prompt: string, owner: OwnerPrincipal) => Promise<string>;
  complete: CommitMessageComplete;
  passes: string;
  trash: (paths: readonly string[]) => Promise<void>;
  avatars: GitAvatars;
};

type ActionOf = { [K in GitAction['kind']]: Extract<GitAction, { kind: K }> };

const PLANNERS: { [K in keyof ActionOf]: Planner<ActionOf[K]> } = {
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

const planFor = <K extends keyof ActionOf>(
  context: PlanContext,
  kind: K,
  action: ActionOf[K],
): Promise<Plan> => PLANNERS[kind](context, action);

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

  if (!(await exists(checkout.path))) {
    throw new RequestError(
      'not-found',
      'This checkout is gone. Its directory was moved or deleted.',
    );
  }

  return { checkout, git: gitIn(checkout.path) };
};

type OpenCheckout = ReturnType<typeof opener>;

const createContextReader =
  (dependencies: GitDependencies, open: OpenCheckout) => async (target: GitTarget) => {
    const { checkout, git } = await open(target);

    const [status, refs] = await Promise.all([
      dependencies.agentsIn(checkout.path).then((agents) => readStatus(git, agents)),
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

type ReadContext = ReturnType<typeof createContextReader>;

const elsewhere = (refs: PlanContext['refs']) =>
  new Map(refs.refs.flatMap((ref) => (ref.worktree ? [[ref.ref, ref.worktree] as const] : [])));

const STATUS_REUSE_MS = 2000;

type StatusCache = ReturnType<
  typeof createPromiseCache<string, Awaited<ReturnType<typeof readStatus>>>
>;

const createReads = (
  dependencies: GitDependencies,
  open: OpenCheckout,
  readContext: ReadContext,
  statuses: StatusCache,
) => {
  const readGraph = createGraphReader();
  const authorsPage = createAuthorsReader();

  return {
    status: async (target: GitTarget) => {
      const { checkout, git } = await open(target);

      return statuses.read(checkout.path, () =>
        dependencies.agentsIn(checkout.path).then((agents) => readStatus(git, agents)),
      );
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
    authors: async (target: GitTarget, query: Parameters<AuthorsReader>[2]) => {
      const { git } = await open(target);

      const page = await authorsPage(git, await readRefs(git), query);
      const picture = await dependencies.avatars.pictures(git, page.authors);

      return { ...page, authors: page.authors.map(picture) };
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
      const { context } = await readContext(target);
      const entries = await readUndo(context.git, elsewhere(context.refs));

      return { entries: entries.map(({ kind: _kind, ...entry }) => entry) };
    },
  };
};

const preview = async (
  readContext: ReadContext,
  target: GitTarget,
  action: GitAction,
): Promise<GitPreview> => {
  const { checkout, context } = await readContext(target);
  const plan = await planFor(context, action.kind, action);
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
  readContext: ReadContext,
  target: GitTarget,
  { action, confirm, override }: GitActionRequest,
): Promise<GitActionResult> => {
  const { checkout, context } = await readContext(target);

  if (context.status.agents.length && !override) return agentsWorking(context.status.agents);

  const plan = await planFor(context, action.kind, action);

  if (plan.refused) return { outcome: 'refused', reason: 'not-allowed', message: plan.refused };

  if (plan.destructive && !confirm) {
    return {
      outcome: 'refused',
      reason: 'confirm',
      message: `Preview it first: ${(plan.lost.join('; ') || plan.summary).replace(/\.$/, '')}.`,
    };
  }

  if (plan.destructive && !confirms(confirm, subjectOf(checkout.path, action, plan))) {
    return {
      outcome: 'refused',
      reason: 'changed',
      message: 'The checkout changed since the preview. Preview it again.',
    };
  }

  return plan.run();
};

const undo = async (
  readContext: ReadContext,
  target: GitTarget,
  { id, override }: { id: string; override: boolean },
): Promise<GitActionResult> => {
  const { context } = await readContext(target);

  if (context.status.agents.length && !override) return agentsWorking(context.status.agents);

  const entry = (await readUndo(context.git, elsewhere(context.refs))).find(
    (each) => each.id === id,
  );

  if (!entry) {
    return {
      outcome: 'refused',
      reason: 'changed',
      message: "That change can't be undone any more.",
    };
  }

  return runUndo(context, entry);
};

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

export const createGit = (dependencies: GitDependencies) => {
  const open = opener(dependencies);
  const readContext = createContextReader(dependencies, open);
  const statuses: StatusCache = createPromiseCache({ ttlMs: STATUS_REUSE_MS, maxEntries: 32 });

  return {
    ...createReads(dependencies, open, readContext, statuses),
    preview: (target: GitTarget, action: GitAction) => preview(readContext, target, action),
    action: (target: GitTarget, request: GitActionRequest) =>
      act(readContext, target, request).finally(statuses.clear),
    undo: (target: GitTarget, request: { id: string; override: boolean }) =>
      undo(readContext, target, request).finally(statuses.clear),
    ask: async (target: GitTarget, asked: GitAsk, owner: OwnerPrincipal) => {
      const { checkout, context } = await readContext(target);

      const prompt =
        asked.intent === 'explain'
          ? await explaining(context.git, asked.commit)
          : PROMPTS[asked.intent](context.status.operation);

      return { key: await dependencies.ask(checkout, prompt, owner) };
    },
    commitMessage: async (
      target: GitTarget,
      request: GitCommitMessageRequest,
      signal?: AbortSignal,
    ) => generateCommitMessage((await open(target)).git, dependencies.complete, request, signal),
  };
};

export type GitService = ReturnType<typeof createGit>;
