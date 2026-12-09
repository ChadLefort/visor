import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { isChat } from '@visor/shared/chats/ticket';
import type { TicketState } from '@visor/shared/chats/ticket';
import { isMissing } from '@visor/shared/fs-errors';
import { OBJECT_ID } from '@visor/shared/git/commit-ids';
import { scopeCommit } from '@visor/shared/git/diff-scopes';
import type { DiffScope, WorkspaceDiff } from '@visor/shared/git/diff-scopes';
import { parseWorktreeList } from '@visor/shared/git/worktree-list';
import { branchBelongsTo } from '@visor/shared/github/github';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import * as z from 'zod/mini';

import { captureGit, filterOverrides } from '~/server/processes/git';

import { defaultBranch } from './git-policy';

const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;

type Git = (args: string[]) => Promise<string>;

type Checkout = { branch: string; head: string } | { unavailable: string };

type Comparison = { main?: { ref: string; id: string }; base: string } | { unavailable: string };

// Its message is written for the owner, so the diff view shows it as it is.
class GitReadError extends Error {}

const gitFailure = (cause: unknown, { timedOut = false, overLimit = false }) => {
  if (overLimit) {
    return new GitReadError(
      'Diff exceeds the 2 MiB output limit. Narrow the changes locally and refresh.',
      { cause },
    );
  }

  if (timedOut) {
    return new GitReadError(
      'Git diff capture timed out. Try again after local Git activity finishes.',
      {
        cause,
      },
    );
  }

  return new GitReadError(
    'Git could not read this workspace. Ensure it is an accessible Git checkout with a committed HEAD.',
    { cause },
  );
};

const gitRunner = (workspace: string, filterOverrides: readonly string[] = []): Git => {
  const signal = AbortSignal.timeout(10_000);

  return async (args) => {
    const result = await captureGit([...filterOverrides, ...args], {
      cwd: workspace,
      timeout: 5000,
      maxBuffer: MAX_OUTPUT_BYTES,
      signal,
    }).catch((error: unknown) => {
      throw gitFailure(error, { timedOut: signal.aborted });
    });

    if (result.ok) return result.stdout;

    // Stopped by its timeout or the overall signal, since Git ends itself without one.
    throw gitFailure(result, { timedOut: result.signal !== null, overLimit: result.overLimit });
  };
};

/** The branch of HEAD's full name; empty when detached, as `git branch --show-current` has it. */
const branchOf = (ref = '') =>
  ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : '';

const readCheckout = async (
  git: Git,
  workspace: string,
  ticket: TicketState,
): Promise<Checkout> => {
  // One rev-parse, which fails as `--verify` would when HEAD has no commit. The checkout root comes
  // last, so a newline in its path stays in it.
  const [head = '', ref, ...root] = (
    await git(['rev-parse', 'HEAD^{commit}', '--symbolic-full-name', 'HEAD', '--show-toplevel'])
  ).split('\n');

  const branch = branchOf(ref);

  if ((await realpath(root.join('\n').trimEnd())) !== workspace) {
    return { unavailable: 'The worktree must be the Git checkout root.' };
  }

  // Ticket worktrees are named after the ticket; a chat diffs whatever branch it works on, and
  // keeps that branch when it takes on stages.
  const ticketBranch = branchBelongsTo(branch, ticket.key) || branch === ticket.branch;

  if (!isChat(ticket) && !ticketBranch) {
    return {
      unavailable: `Check out ${ticket.key} or ${ticket.key}-<description> in the worktree to view its diff.`,
    };
  }

  if (!OBJECT_ID.test(head)) return { unavailable: 'Git returned an invalid HEAD.' };

  return { branch, head };
};

// Names read from gh and git are used as refs only when they look like branch names.
const SAFE_BRANCH = /^(?!-)[\w./-]{1,200}$/;

const StackCatalogSchema = z.object({
  stacks: z.optional(
    z.array(
      z.object({
        trunk: z.optional(z.object({ branch: z.optional(z.unknown()) })),
        branches: z.optional(z.array(z.object({ branch: z.optional(z.unknown()) }))),
      }),
    ),
  ),
});

// oxlint-disable-next-line visor/comments -- gh-stack storage location and CLI cost
// gh-stack keeps its stacks in this file. `gh stack view --json` would also look up each branch's PR.
const readStacks = async (git: Git) => {
  const common = (await git(['rev-parse', '--path-format=absolute', '--git-common-dir'])).trim();

  try {
    return StackCatalogSchema.parse(await Bun.file(join(common, 'gh-stack')).json()).stacks ?? [];
  } catch (error) {
    if (isMissing(error)) return [];

    throw new GitReadError("gh-stack's stack file doesn't read, so the base branch isn't known.", {
      cause: error,
    });
  }
};

const stackBase = async (git: Git, branch: string) => {
  for (const stack of await readStacks(git)) {
    const names = (stack.branches ?? []).map((entry) => entry.branch);
    const index = names.indexOf(branch);

    if (index === 0) return stack.trunk?.branch;

    if (index > 0) return names[index - 1];
  }

  return undefined;
};

const baseBranch = async (git: Git, branch: string, ticket: TicketState) => {
  const [stacked, recorded] = await Promise.all([
    stackBase(git, branch),
    git(['config', '--get', `branch.${branch}.gh-merge-base`]).catch(
      () =>
        /* A branch without gh's optional base setting falls back to other base candidates. */ '',
    ),
  ]);

  const candidates = [
    stacked,
    ticket.results.findLast((result) => result.part?.branch)?.part?.branch,
    recorded.trim(),
  ];

  return candidates.find(
    (name): name is string => typeof name === 'string' && SAFE_BRANCH.test(name) && name !== branch,
  );
};

// The branch locally, or as last fetched; no fetch is performed.
const branchRef = async (git: Git, name: string) => {
  for (const ref of [`refs/heads/${name}`, `refs/remotes/origin/${name}`]) {
    const id = (
      await git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).catch(
        () => /* Try the remote-tracking ref when the local branch is absent. */ '',
      )
    ).trim();

    if (OBJECT_ID.test(id)) return ref;
  }

  return undefined;
};

const NO_MAIN =
  'Branch comparison requires a local or fetched default branch. No fetch is performed.';

const isAncestor = (git: Git, commit: string, of: string) =>
  git(['merge-base', '--is-ancestor', commit, of]).then(
    () => true,
    () => false,
  );

// oxlint-disable-next-line visor/comments -- git rebase and stale local refs
// Against main, the newest merge base among the default branch as recorded when the worktree was
// made, its local branch and origin's: a rebase onto a newer main moves past the recorded commit,
// and a local main left behind origin's would pull in the commits it missed. No fetch is performed.
const mainComparison = async (
  git: Git,
  workspace: string,
  recorded?: string,
): Promise<Comparison> => {
  const name = (await defaultBranch(workspace))?.name;

  if (!name) return { unavailable: NO_MAIN };

  const ref = `refs/heads/${name}`;

  const main = (
    await git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).catch(
      // oxlint-disable-next-line visor/comments -- git repos may lack a local default branch
      // A repository need not have a local default branch.
      () => '',
    )
  ).trim();

  const refs = [recorded, main, `refs/remotes/origin/${name}`].filter(
    (ref): ref is string => !!ref,
  );

  const bases = await Promise.all(
    refs.map(async (ref) =>
      (
        await git(['merge-base', 'HEAD', ref]).catch(
          () => /* A missing or unrelated ref cannot supply a comparison base. */ '',
        )
      ).trim(),
    ),
  );

  let newest: string | undefined;

  for (const base of bases) {
    if (OBJECT_ID.test(base) && (!newest || (await isAncestor(git, newest, base)))) newest = base;
  }

  if (!newest) return { unavailable: NO_MAIN };

  return { ...(OBJECT_ID.test(main) ? { main: { ref, id: main } } : {}), base: newest };
};

// Against a commit, that commit itself as this checkout has it, not where it meets HEAD.
const commitComparison = async (git: Git, id: string): Promise<Comparison> => {
  const found = (
    await git(['rev-parse', '--verify', '--quiet', `${id}^{commit}`]).catch(
      () => /* An id this checkout doesn't have, or one that isn't a commit. */ '',
    )
  ).trim();

  return OBJECT_ID.test(found)
    ? { base: found }
    : { unavailable: `${id} isn't a commit in this checkout.` };
};

// Against main, `recorded` is the commit main was at when the worktree was made, when known;
// against the base branch, `target` is that branch.
const branchComparison = async (
  git: Git,
  scope: DiffScope,
  head: string,
  { workspace, target, recorded }: { workspace: string; target?: string; recorded?: string },
): Promise<Comparison> => {
  if (scope === 'working') return { base: head };

  const commit = scopeCommit(scope);

  if (commit) return commitComparison(git, commit);

  if (!target) return mainComparison(git, workspace, recorded);

  const base = (await git(['merge-base', 'HEAD', target])).trim();

  if (!OBJECT_ID.test(base)) {
    return { unavailable: 'Git could not find a valid comparison merge-base.' };
  }

  return { base };
};

const readChanges = async (git: Git, scope: DiffScope, base: string) => {
  const [patch, untracked] = await Promise.all([
    git([
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      '--no-renames',
      '--ignore-submodules=dirty',
      '--submodule=short',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      scope === 'working' ? 'HEAD' : base,
      '--',
    ]),
    git(['ls-files', '--others', '--exclude-standard', '-z']),
  ]);

  return { patch, untracked: untracked.split('\0').filter(Boolean) };
};

// Read only once the changes are captured, so a checkout that moved during capture shows up.
// One rev-parse: HEAD's commit, main's when the diff compared against it, then HEAD's full name.
const checkoutChanged = async (
  git: Git,
  branch: string,
  head: string,
  main?: { ref: string; id: string },
) => {
  const lines = (
    await git([
      'rev-parse',
      'HEAD^{commit}',
      ...(main ? [`${main.ref}^{commit}`] : []),
      '--symbolic-full-name',
      'HEAD',
    ])
  ).split('\n');

  const [finalHead, finalMain, ref] = main ? lines : [lines[0], undefined, lines[1]];

  return branch !== branchOf(ref) || head !== finalHead || main?.id !== finalMain;
};

type BaseTarget = { name: string; ref: string } | { unavailable: string };

const baseTarget = async (git: Git, branch: string, ticket: TicketState): Promise<BaseTarget> => {
  const name = await baseBranch(git, branch, ticket);

  if (!name) {
    return {
      unavailable: `No base branch is recorded for ${branch}. Compare against main instead.`,
    };
  }

  const ref = await branchRef(git, name);

  return ref ? { name, ref } : { unavailable: `The base branch ${name} isn't in this checkout.` };
};

const failureReason = (error: unknown) => {
  if (error instanceof GitReadError) return error.message;

  return 'WORKSPACE is unavailable. Check that the configured checkout still exists.';
};

const linkedWorktree = async (repository: string, key: string) => {
  if (!isTaskKey(key)) return undefined;

  try {
    const root = await realpath(repository);
    const list = await gitRunner(root)(['worktree', 'list', '--porcelain']);

    return parseWorktreeList(list).findLast(
      ({ path, branch, prunable }) =>
        path !== root && !prunable && !!branch && branchBelongsTo(branch, key),
    )?.path;
  } catch {
    return undefined;
  }
};

export const chatCheckout = async (repository: string, linkedTicket?: { key: string }) =>
  (linkedTicket && (await linkedWorktree(repository, linkedTicket.key))) || repository;

export const workCheckout = async (
  ticket: Pick<TicketState, 'kind' | 'workspace' | 'repository' | 'linkedTicket'>,
) => {
  if (ticket.workspace) return ticket.workspace;

  return isChat(ticket) && ticket.repository
    ? chatCheckout(ticket.repository, ticket.linkedTicket)
    : undefined;
};

export const readWorkspaceDiff = async (
  ticket: TicketState,
  scope: DiffScope,
  baseCommit?: string,
): Promise<WorkspaceDiff> => {
  const unavailable = (reason: string): WorkspaceDiff => ({ available: false, scope, reason });

  if (!ticket.workspace) return unavailable('The worktree is created when Reproduce begins.');

  if (!isTaskKey(ticket.key)) return unavailable('This ticket has an invalid key.');

  if (baseCommit !== undefined && !OBJECT_ID.test(baseCommit)) {
    return unavailable('The comparison commit is invalid.');
  }

  try {
    const workspace = await realpath(ticket.workspace);
    const git = gitRunner(workspace);
    const checkout = await readCheckout(git, workspace, ticket);

    if ('unavailable' in checkout) return unavailable(checkout.unavailable);

    const { branch, head } = checkout;
    const target = scope === 'base' ? await baseTarget(git, branch, ticket) : undefined;

    if (target && 'unavailable' in target) return unavailable(target.unavailable);

    const comparison = await branchComparison(git, scope, head, {
      workspace,
      target: target?.ref,
      recorded: baseCommit,
    });

    if ('unavailable' in comparison) return unavailable(comparison.unavailable);

    const unfiltered = gitRunner(
      workspace,
      filterOverrides(await git(['config', '--null', '--name-only', '--list'])),
    );

    const { patch, untracked } = await readChanges(unfiltered, scope, comparison.base);

    if (await checkoutChanged(git, branch, head, comparison.main)) {
      return unavailable(
        'The checkout changed during capture. Refresh to capture the current branch.',
      );
    }

    return {
      available: true,
      scope,
      patch,
      branch,
      base: comparison.base,
      ...(target ? { baseBranch: target.name } : {}),
      untracked,
      capturedAt: new Date().toISOString(),
    };
  } catch (error) {
    return unavailable(failureReason(error));
  }
};
