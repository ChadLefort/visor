import { sharedProfilePaths } from '~/server/database/profile-paths';
import { connectBackend } from '~/server/local-backend/control';
import type { BackendClient } from '~/server/local-backend/control';
import { existingRoot } from '~/server/local-backend/control-files';

import { createBrowserHandoff } from './launch/browser-handoff';

const connectSharedBackend = async () => {
  const root = await existingRoot(sharedProfilePaths().root);

  return root ? connectBackend({ root }) : undefined;
};

export const reuseWebBackend = async (
  options: { open: boolean; development?: boolean },
  dependencies: {
    connect?: () => Promise<BackendClient | undefined>;
    browser?: Parameters<typeof createBrowserHandoff>[1];
    log?: (message: string) => void;
  } = {},
) => {
  if (process.env.VISOR_DATABASE) {
    return false;
  }

  const client = await (dependencies.connect ?? connectSharedBackend)();

  if (!client) {
    return false;
  }

  if (options.development) {
    throw new Error(
      'Development cannot reuse an existing backend: it would serve old code without HMR. Stop or pause active work, explicitly stop the backend with bun run backend:stop, then launch dev again. No backend was stopped.',
    );
  }

  const log = dependencies.log ?? console.log;

  log(`Reusing the existing Visor backend at ${client.origin}`);

  if (options.open) {
    const uid = process.getuid?.();

    if (uid === undefined) {
      throw new Error('Private browser launch requires an OS filesystem owner.');
    }

    await createBrowserHandoff(
      {
        issuePrivateClaim: async () => ({
          ...(await client.claimSession()),
          origin: client.origin,
        }),
      },
      dependencies.browser ?? {
        directory: sharedProfilePaths().launches,
        uid,
        keepAlive: true,
      },
    );
  }

  return true;
};
