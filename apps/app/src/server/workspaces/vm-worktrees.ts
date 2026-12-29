import { realpath } from 'node:fs/promises';

import { getLogger } from '@logtape/logtape';
import { runsOffHost } from '@visor/shared/chats/ticket';
import { skipProjectHooks } from '@visor/shared/git/project-hooks.node';
import { worktreeRecord } from '@visor/shared/git/worktree-record.node';
import { vmsSharing } from '@visor/shared/vms/vm-holds';
import { DEVVM_MISSING } from '@visor/shared/vms/vm-protocol';

import type { FeatureContext } from '~/server/runtime/feature-context';
import { createSerial } from '~/server/runtime/serialize';
import type { listVms } from '~/server/vms/vm-cli';
import { BoardDoc, WorkspaceDoc } from '~/server/workflow/documents';

import { hookGit, installPushHook } from './push-hook';

const logger = getLogger(['visor', 'workspaces', 'vm-worktrees']);

// oxlint-disable-next-line visor/comments -- Git locks the config that a repository's worktrees share
// One at a time, since Git locks the config that a repository's worktrees share.
const each = async (worktrees: readonly string[], skip: (worktree: string) => Promise<void>) => {
  for (const worktree of worktrees) {
    if (!(await worktreeRecord(worktree))) continue;

    await skip(worktree).catch((error: unknown) => {
      logger.warning("The project's Git hooks may still run in {worktree}: {error}", {
        worktree,
        error,
      });
    });
  }
};

const withoutDevvm = (error: unknown) => error instanceof Error && error.message === DEVVM_MISSING;

const canonical = (path: string) => realpath(path).catch(() => path);

export const sharesWithVm = async (worktree: string, vms: typeof listVms) => {
  const folder = await canonical(worktree);

  return vms(undefined, { folders: [folder], anyVersion: true }).then(
    (listed) => vmsSharing(listed, folder).length > 0,
    (error: unknown) => {
      if (withoutDevvm(error)) return false;

      logger.warning(
        "The project's Git hooks stay off in {worktree}, because Visor couldn't tell whether a VM shares it: {error}",
        { worktree, error },
      );

      return true;
    },
  );
};

const ticketWorktrees = async ({ harness, root, context }: FeatureContext) => {
  const { tickets = {} } = (await harness().snapshot(BoardDoc, root().id, context)) ?? {};

  const stored = await Promise.all(
    Object.values(tickets).map((id) => harness().snapshot(WorkspaceDoc, id, context)),
  );

  return stored.flatMap((each) =>
    each?.workspace ? [{ path: each.workspace, mode: each.mode }] : [],
  );
};

export const skipHooksOfVmTickets = async (late: FeatureContext, passes: string) => {
  const inVm = (await ticketWorktrees(late)).filter(({ mode }) => runsOffHost(mode));

  await each(
    inVm.map(({ path }) => path),
    (worktree) => installPushHook(worktree, { passes, inVm: true }),
  );
};

const skipHooksInSharedFolders = async (
  late: FeatureContext,
  vms: typeof listVms,
  passes: string,
) => {
  const listed = await vms().catch((error: unknown) => {
    if (!withoutDevvm(error)) {
      logger.warning("Couldn't list the VMs whose worktrees skip Git hooks: {error}", { error });
    }

    return [];
  });

  if (!listed.length) return;

  const shared = (folder: string) => vmsSharing(listed, folder).length > 0;

  const tickets = await Promise.all(
    (await ticketWorktrees(late)).map(({ path }) => canonical(path)),
  );

  await each(tickets.filter(shared), (worktree) =>
    installPushHook(worktree, { passes, inVm: true }),
  );
  await each(
    listed
      .map(({ folder }) => folder)
      .filter((folder) => shared(folder) && !tickets.includes(folder)),
    (worktree) => skipProjectHooks(hookGit(worktree)),
  );
};

export const createHookSkipping = (late: FeatureContext, vms: typeof listVms, passes: string) => {
  const inTurn = createSerial();

  return () => {
    inTurn(() => skipHooksInSharedFolders(late, vms, passes)).catch((error: unknown) => {
      logger.warning("The project's Git hooks may still run in a VM's worktree: {error}", {
        error,
      });
    });
  };
};
