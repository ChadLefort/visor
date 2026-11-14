import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { PROFILE_DATABASE } from '@visor/shared/desktop-runtime';

import { readEditorPreferences, writeEditorPreferences } from '../src/desktop/editor-preferences';
import type { DesktopApplication } from '../src/desktop/host';
import { readDesktopInstances } from '../src/desktop/instances';
import { readWindowLook, writeWindowLook } from '../src/desktop/window-look';
import { shareBackend } from '../src/server/local-backend/cli';
import { type BackendClient, connectBackend } from '../src/server/local-backend/control';
import { type BackendLaunchOptions, ensureBackend } from '../src/server/local-backend/launch';

export type DesktopBackendClient = DesktopApplication & { stopBackend: () => Promise<void> };

const claimBackend = (backend: BackendClient, current: () => Promise<BackendClient | undefined>) =>
  backend.claimSession().catch(async (error) => {
    const answering = await current();

    if (!answering) throw error;

    return answering.claimSession();
  });

export const startDesktopClient = async (
  options: BackendLaunchOptions,
  connect: (options: BackendLaunchOptions) => Promise<BackendClient> = ensureBackend,
  share: (backend: BackendClient) => Promise<unknown> = (backend) =>
    shareBackend(backend, { root: options.root, keepAdvertised: true }),
  // Whichever backend answers for the profile now, without starting one.
  current: () => Promise<BackendClient | undefined> = async () => {
    const root = await realpath(options.root);

    return connectBackend({ root, database: join(root, PROFILE_DATABASE) });
  },
): Promise<DesktopBackendClient> => {
  const backend = await connect(options);
  let attached = true;

  const detach = () => {
    attached = false;
  };

  // Serve the app over LAN HTTPS too. Sharing needs an owner password and TLS files, so the
  // window opens either way and a failure only means the app stays local.
  void share(backend).catch((error: unknown) => {
    console.error(
      `Visor LAN sharing is off. ${error instanceof Error ? error.message : 'Sharing failed.'}`,
    );
  });

  const [instances, editorPreferences, windowLook] = await Promise.all([
    readDesktopInstances(options.root),
    readEditorPreferences(options.root),
    readWindowLook(options.root),
  ]);

  return {
    origin: backend.origin,
    ...instances,
    editorPreferences,
    saveEditorPreferences: (preferences) => writeEditorPreferences(options.root, preferences),
    windowLook,
    saveWindowLook: (look) => writeWindowLook(options.root, look),
    claimSession: async () => {
      if (!attached) throw new Error('Desktop is detached.');

      // oxlint-disable-next-line react-doctor/async-defer-await -- The second attached check must follow the claim, so a detach while it was pending still throws.
      const claim = await claimBackend(backend, current);

      if (!attached) throw new Error('Desktop is detached.');

      return claim;
    },
    rejectNewRequests: detach,
    // Visor leaves the backend running, so closing only detaches the window.
    close: async () => detach(),
    stopBackend: async () => {
      try {
        await backend.shutdown();
      } catch (error) {
        // Stopped or restarted outside the app, as with backend:stop, the backend this window
        // started with is gone: stop whichever one answers now, and none answering is stopped.
        const answering = await current().catch((failure: unknown) => {
          throw new AggregateError([error, failure], 'Could not stop the backend.', {
            cause: error,
          });
        });

        await answering?.shutdown();
      }
    },
  };
};
