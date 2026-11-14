import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';

import { memoPromise } from '@/server/cache/promises';
import { projectCheckouts } from '@/server/chats/projects';
import { createPiForkActions } from '@/server/pi-handoff/actions';
import { assertPiStorageOutside, openPiForkArtifacts } from '@/server/pi-handoff/artifacts';
import { createPiForkCapture } from '@/server/pi-handoff/capture';
import type { Config } from '@/server/runtime/config';
import { homeDirectory } from '@/server/runtime/home';
import { type ApplicationLifecycle } from '@/server/runtime/lifecycle';
import { serialize } from '@/server/runtime/serialize';

const context = BACKGROUND_CONTEXT;

type PiForkDependencies = {
  config: Config;
  options: { piForkRoot?: string };
  harness: Harness;
  root: Conversation;
};

const openPiForkActions = async ({ config, options, harness, root }: PiForkDependencies) => {
  const profileId = createHash('sha256').update(resolve(config.database)).digest('hex');

  const artifacts = await openPiForkArtifacts({
    root:
      options.piForkRoot ??
      join(homeDirectory(), '.local', 'share', 'visor', 'pi-sessions', profileId),
    forbiddenRoots: [
      process.cwd(),
      // A folder that does not exist cannot contain the fork storage.
      ...[config.jiraWorkspace, config.worktreeRoot].filter(isFolder),
    ],
  });

  const actions = createPiForkActions({
    artifacts,
    capture: createPiForkCapture({
      harness,
      rootId: root.id,
      context,
      captureCwd: artifacts.captureCwd,
      serialize,
    }),
  });

  return { actions, storage: artifacts.root };
};

// A folder that does not exist cannot contain the fork storage.
const isFolder = (path: string | undefined): path is string => Boolean(path && existsSync(path));

export const createPiFork = (core: PiForkDependencies, lifecycle: ApplicationLifecycle) => {
  const piForkActions = memoPromise(() => openPiForkActions(core), { cacheErrors: true });

  return async () => {
    if (lifecycle.closing) throw new Error('Application is closing.');

    const { actions, storage } = await piForkActions();

    // Projects and their worktree folders come and go, so they're checked on every use.
    await assertPiStorageOutside(
      storage,
      (await projectCheckouts(core.harness, core.root, context)).filter(isFolder),
    );

    return actions;
  };
};
