import { frameUpdateRefusal } from '@visor/shared/frame/frame-update';
import type {
  FrameApp,
  FrameUpdatePush,
  FrameUpdateReport,
} from '@visor/shared/frame/frame-update';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';

import { securityHeaders } from '~/lib/http/response.server';

import type { FrameAppFile } from './app-file';
import type { FramePresence } from './presence';
import { createFrameUpdates } from './updates';

const pushOf = (app: FrameApp, reinstall: boolean): FrameUpdatePush => ({
  versionCode: app.versionCode,
  versionName: app.versionName,
  size: app.size,
  sha256: app.sha256,
  reinstall,
});

export const createFrameAppUpdates = (
  file: FrameAppFile | undefined,
  presence: FramePresence,
  now: () => number,
) => {
  const updates = createFrameUpdates(now);

  const held = async () => (await file?.held()) ?? undefined;

  return {
    updates,
    held,
    upload: async (
      body: ReadableStream<Uint8Array> | null,
      signal: AbortSignal,
      authorized: () => Promise<boolean>,
    ) => {
      if (!file) {
        throw new WorkflowControlError(
          'unavailable',
          'Visor has no profile directory for the frame app.',
        );
      }

      return file.save(body, signal, authorized);
    },
    send: async (device: string, reinstall: boolean) => {
      const app = await held();
      const frame = presence.of(device);
      const refusal = frameUpdateRefusal(frame, app, reinstall);

      if (refusal || !app) throw new WorkflowControlError('invalid-request', refusal ?? 'No APK.');

      // The same version goes only as a reinstall, which the frame checks again.
      const push = pushOf(app, app.versionCode === frame.build);

      if (!updates.send(device, push, frame.build)) {
        throw new WorkflowControlError('unavailable', 'The frame is offline.');
      }

      return updates.of(device);
    },
    apk: async () => {
      if (!file || !(await held())) {
        throw new RequestError('not-found', 'Visor holds no frame app.');
      }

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
