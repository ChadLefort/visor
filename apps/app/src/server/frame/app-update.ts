import {
  type FrameApp,
  type FrameUpdatePush,
  frameUpdateRefusal,
  type FrameUpdateReport,
} from '@visor/shared/frame-update';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';

import { securityHeaders } from '@/lib/http/response.server';

import type { FrameAppFile } from './app-file';
import type { FramePresence } from './presence';
import { createFrameUpdates } from './updates';

/**
 * Sending the frame's app to paired frames: the APK Visor holds, the update event to one frame's
 * streams, the download only that frame may make, and what it reports back. Without a profile
 * folder (a test's frame), there's no APK to hold and nothing to send.
 */
export const createFrameAppUpdates = (
  file: FrameAppFile | undefined,
  presence: FramePresence,
  now: () => number,
) => {
  const updates = createFrameUpdates(now);

  const held = async () => (await file?.held()) ?? undefined;

  const pushOf = (app: FrameApp, reinstall: boolean): FrameUpdatePush => ({
    versionCode: app.versionCode,
    versionName: app.versionName,
    size: app.size,
    sha256: app.sha256,
    reinstall,
  });

  return {
    updates,
    held,
    /** Settings, Frame's upload: the new APK in place of the held one, refused unless it's the frame's. */
    upload: async (
      body: ReadableStream<Uint8Array> | null,
      signal: AbortSignal,
      authorized: () => Promise<boolean>,
    ) => {
      if (!file)
        throw new WorkflowControlError(
          'unavailable',
          'Visor has no profile folder for the frame app.',
        );

      return file.save(body, signal, authorized);
    },
    /** Offers a paired frame the held APK, on the terms `frameUpdateRefusal` sets. */
    send: async (device: string, reinstall: boolean) => {
      const app = await held();
      const frame = presence.of(device);
      const refusal = frameUpdateRefusal(frame, app, reinstall);

      if (refusal || !app) throw new WorkflowControlError('invalid-request', refusal ?? 'No APK.');

      // The same version goes only as a reinstall, which the frame checks again.
      const push = pushOf(app, app.versionCode === frame.build);

      if (!updates.send(device, push, frame.build))
        throw new WorkflowControlError('unavailable', 'The frame is offline.');

      return updates.of(device);
    },
    /** The held APK, for a paired frame only (the route checks that), never cached on the way. */
    apk: async () => {
      if (!file || !(await held()))
        throw new RequestError('not-found', 'Visor holds no frame app.');

      return new Response(Bun.file(file.path), {
        headers: {
          ...securityHeaders(),
          'Content-Type': 'application/vnd.android.package-archive',
          'Cache-Control': 'no-store',
        },
      });
    },
    report: (device: string, report: FrameUpdateReport) => updates.report(device, report),
  };
};

export type FrameAppUpdates = ReturnType<typeof createFrameAppUpdates>;
