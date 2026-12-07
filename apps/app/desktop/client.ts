import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';
import type { InstanceList } from '@visor/shared/link/instances';

import type { DesktopApplication } from '../src/desktop/host';
import { shareBackend } from '../src/server/local-backend/cli';
import { connectBackend } from '../src/server/local-backend/control';
import type { BackendClient } from '../src/server/local-backend/control';
import { ensureBackend } from '../src/server/local-backend/launch';
import type { BackendLaunchOptions } from '../src/server/local-backend/launch';

export type DesktopBackendClient = DesktopApplication & { stopBackend: () => Promise<void> };

const claimBackend = (backend: BackendClient, current: () => Promise<BackendClient | undefined>) =>
  backend.claimSession().catch(async (error: unknown) => {
    const answering = await current();

    if (!answering) {
      throw error;
    }

    return answering.claimSession();
  });

const LIST_RETRY_MS = 1000;

const followInstanceList = async (
  first: BackendClient,
  current: () => Promise<BackendClient | undefined>,
  waitToRetry: () => Promise<unknown>,
  attached: () => boolean,
  changed: (list: InstanceList) => void,
) => {
  let backend: BackendClient | undefined = first;
  let tag: string | undefined;

  while (attached()) {
    const answer = await backend?.instanceList(tag).catch(() => undefined);

    if (!answer) {
      await waitToRetry();
      backend = await current().catch(() => undefined);
    } else if (answer.tag !== tag && attached()) {
      tag = answer.tag;
      changed(answer.list);
    }
  }
};

export const startDesktopClient = async (
  options: BackendLaunchOptions,
  connect: (options: BackendLaunchOptions) => Promise<BackendClient> = ensureBackend,
  share: (backend: BackendClient) => Promise<unknown> = (backend) =>
    shareBackend(backend, { root: options.root, keepAdvertised: true }),
  current: () => Promise<BackendClient | undefined> = async () => {
    const root = await realpath(options.root);

    return connectBackend({ root, database: join(root, PROFILE_DATABASE) });
  },
  waitToRetry: () => Promise<unknown> = () => Bun.sleep(LIST_RETRY_MS),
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

  return {
    origin: backend.origin,
    reportLaunch: backend.reportLaunch,
    paneHost: backend.paneHost,
    paneSeen: backend.paneSeen,
    followInstances: (changed) =>
      void followInstanceList(backend, current, waitToRetry, () => attached, changed),
    claimSession: async () => {
      if (!attached) {
        throw new Error('Desktop is detached.');
      }

      // oxlint-disable-next-line react-doctor/async-defer-await -- The second attached check must follow the claim, so a detach while it was pending still throws.
      const claim = await claimBackend(backend, current);

      if (!attached) {
        throw new Error('Desktop is detached.');
      }

      return claim;
    },
    rejectNewRequests: detach,
    // Visor leaves the backend running, so closing only detaches the window.
    close: async () => detach(),
    stopBackend: async () => {
      let shutdownError: unknown;

      try {
        await backend.shutdown();

        return;
      } catch (error) {
        shutdownError = error;
      }

      // Stopped or restarted outside the app, as with backend:stop, the backend this window
      // started with is gone: stop whichever one answers now, and none answering is stopped.
      const answering = await current().catch((error: unknown) => {
        throw new AggregateError([shutdownError, error], 'Could not stop the backend.', {
          cause: shutdownError,
        });
      });

      await answering?.shutdown();
    },
  };
};
