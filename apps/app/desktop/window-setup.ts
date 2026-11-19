import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { PROFILE_DATABASE } from '@visor/shared/desktop-runtime';
import * as z from 'zod/mini';

import { readEditorPreferences, writeEditorPreferences } from '../src/desktop/editor-preferences';
import type { DesktopWindowSetup } from '../src/desktop/host';
import { readDesktopInstances } from '../src/desktop/instances';
import { readLaunchColors, writeLaunchColors } from '../src/desktop/launch-colors';
import { ownedOrigin } from '../src/desktop/navigation';
import { readWindowLook, writeWindowLook } from '../src/desktop/window-look';
import { BACKEND_PORT } from '../src/lib/ports.server';
import { type BackendClient, connectBackend } from '../src/server/local-backend/control';

// Where the profile's settings say the backend listens, read leniently: anything else is no answer.
const ConfigOriginSchema = z.object({ settings: z.object({ origin: z.string() }) });

/** A loopback address with its own port, as the backend requires of the desktop's origin. */
const loopbackOrigin = (origin: string) => {
  try {
    const exact = ownedOrigin(`${origin}/`);
    const url = new URL(exact);

    return url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port ? exact : undefined;
  } catch {
    return undefined;
  }
};

const configuredOrigin = async (root: string) => {
  const config = ConfigOriginSchema.safeParse(
    await Bun.file(join(root, 'config.json'))
      .json()
      .catch(() => undefined),
  );

  return config.success ? loopbackOrigin(config.data.settings.origin) : undefined;
};

const runningBackend = async (root: string) => {
  const canonical = await realpath(root).catch(() => undefined);

  return canonical
    ? connectBackend({ root: canonical, database: join(canonical, PROFILE_DATABASE) }).catch(
        () => undefined,
      )
    : undefined;
};

/**
 * Where the window's app page will be, and how the window looks, from the profile's own files, so
 * the window opens before the backend answers. A backend already running gives its own address;
 * otherwise it's the one the profile's settings name, which a new profile's backend takes too. The
 * window only loads the app once the backend answers for this same address.
 */
export const prepareDesktopWindow = async (
  root: string,
  running: (root: string) => Promise<BackendClient | undefined> = runningBackend,
): Promise<DesktopWindowSetup & { running: boolean }> => {
  const [backend, configured, instances, editorPreferences, windowLook, launchColors] =
    await Promise.all([
      running(root),
      configuredOrigin(root),
      readDesktopInstances(root),
      readEditorPreferences(root),
      readWindowLook(root),
      readLaunchColors(root),
    ]);

  return {
    origin: backend?.origin ?? configured ?? `http://127.0.0.1:${BACKEND_PORT}`,
    running: Boolean(backend),
    ...instances,
    editorPreferences,
    saveEditorPreferences: (preferences) => writeEditorPreferences(root, preferences),
    windowLook,
    saveWindowLook: (look) => writeWindowLook(root, look),
    launchColors,
    saveLaunchColors: (colors) => writeLaunchColors(root, colors),
  };
};
