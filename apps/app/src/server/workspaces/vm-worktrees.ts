import { getLogger } from '@logtape/logtape';
import { runsOffHost } from '@visor/shared/chats/ticket';
import { skipProjectHooks } from '@visor/shared/git/project-hooks.node';
import { worktreeRecord } from '@visor/shared/git/worktree-record.node';
import { DEVVM_MISSING } from '@visor/shared/vms/vm-protocol';

import type { FeatureContext } from '~/server/runtime/feature-context';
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

export const skipHooksOfVmTickets = async (
  { harness, root, context }: FeatureContext,
  passes: string,
) => {
  const { tickets = {} } = (await harness().snapshot(BoardDoc, root().id, context)) ?? {};
  const worktrees: string[] = [];

  for (const id of Object.values(tickets)) {
    const stored = await harness().snapshot(WorkspaceDoc, id, context);

    if (stored?.workspace && runsOffHost(stored.mode)) worktrees.push(stored.workspace);
  }

  await each(worktrees, (worktree) => installPushHook(worktree, { passes, inVm: true }));
};

export const skipHooksInOwnVms = async (vms: typeof listVms) => {
  const listed = await vms().catch((error: unknown) => {
    if (!(error instanceof Error && error.message === DEVVM_MISSING)) {
      logger.warning("Couldn't list the VMs whose worktrees skip Git hooks: {error}", { error });
    }

    return [];
  });

  await each(
    listed.flatMap(({ folder, clone }) => (clone ? [] : [folder])),
    (worktree) => skipProjectHooks(hookGit(worktree)),
  );
};
