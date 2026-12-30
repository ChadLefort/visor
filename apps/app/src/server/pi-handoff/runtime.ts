import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';

import { memoPromise } from '~/server/cache/promises';
import { projectCheckouts } from '~/server/chats/projects';
import { assertPiStorageOutside, openPiForkArtifacts } from '~/server/pi-handoff/artifacts';
import { createPiForkCapture } from '~/server/pi-handoff/capture';
import type { PiForkActions } from '~/server/pi-handoff/route';
import type { Config } from '~/server/runtime/config';
import { homeDirectory } from '~/server/runtime/home';
import type { Lifecycle } from '~/server/runtime/lifecycle';
import { serialize } from '~/server/runtime/serialize';

const context = BACKGROUND_CONTEXT;

type PiForkDependencies = {
  lifecycle: Lifecycle;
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
    forbiddenRoots: [process.cwd()],
  });

  const capture = createPiForkCapture({
    harness,
    rootId: root.id,
    context,
    captureCwd: artifacts.root,
    serialize,
  });

  const actions: PiForkActions = {
    create: async (ownerId, ticketKey) =>
      artifacts.create(ownerId, ticketKey, await capture(ticketKey)),
    download: artifacts.read,
  };

  return { actions, storage: artifacts.root };
};

const isDirectory = (path: string | undefined): path is string => Boolean(path && existsSync(path));

export const createPiFork = (core: PiForkDependencies) => {
  const piForkActions = memoPromise(() => openPiForkActions(core), { cacheErrors: true });

  return async () => {
    if (core.lifecycle.isClosing()) throw new Error('Application is closing.');

    const { actions, storage } = await piForkActions();

    await assertPiStorageOutside(
      storage,
      (
        await projectCheckouts({ harness: () => core.harness, root: () => core.root, context })
      ).filter(isDirectory),
    );

    return actions;
  };
};
