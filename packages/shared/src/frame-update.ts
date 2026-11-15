import * as z from 'zod/mini';

/**
 * Updating the frame's Android app from Visor. The owner gives Visor an APK in Settings, Frame;
 * Visor reads its package, version and signing certificate, and sends a paired frame the
 * `FRAME_UPDATE_EVENT` on its stream. The frame downloads the APK from `FRAME_ROUTES.updateApk`,
 * checks it against what the event said and hands it to Android, reporting each step at
 * `FRAME_ROUTES.update`. Only the native app takes part: the web version can't install anything.
 */

/** The only package Visor holds or a frame installs. */
export const FRAME_APP_PACKAGE = 'com.visor.frame';

/** The largest APK Visor takes. The frame's is about 2 MB. */
export const FRAME_APK_MAX_BYTES = 64 * 1024 * 1024;

/** The event on a frame's stream that offers it an update; never a section, so never replayed. */
export const FRAME_UPDATE_EVENT = 'update';

/** A frame's Android version code, sent with every native request, like `10203`. */
export const FRAME_BUILD_HEADER = 'x-visor-frame-build';

/** The SHA-256 of the certificate the frame's app is signed with, as 64 hex digits. */
export const FRAME_SIGNER_HEADER = 'x-visor-frame-signer';

const sha256 = z.string().check(z.regex(/^[0-9a-f]{64}$/));
const versionCode = z.int().check(z.minimum(1), z.maximum(2_100_000_000));
const versionName = z.string().check(z.minLength(1), z.maxLength(40));
const instant = z.string().check(z.maxLength(40));

/** The APK Visor holds, as read from the file itself. */
export const FrameAppSchema = z.object({
  versionCode,
  versionName,
  size: z.int().check(z.minimum(1), z.maximum(FRAME_APK_MAX_BYTES)),
  sha256,
  /** The SHA-256 of its signing certificate. */
  signer: sha256,
  uploadedAt: instant,
});

export type FrameApp = z.infer<typeof FrameAppSchema>;

/** What Settings, Frame sends to update one frame. `reinstall` sends the version it already has. */
export const FrameUpdateSendSchema = z.strictObject({
  reinstall: z.optional(z.boolean()),
});

/** The update event's data: what the frame must find in the file it downloads. */
export const FrameUpdatePushSchema = z.object({
  versionCode,
  versionName,
  size: z.int().check(z.minimum(1), z.maximum(FRAME_APK_MAX_BYTES)),
  sha256,
  reinstall: z.boolean(),
});

export type FrameUpdatePush = z.infer<typeof FrameUpdatePushSchema>;

/**
 * Where a frame's update stands. `downloading` and `downloaded` are the frame's; `waiting` for a
 * tap on Android's install screen, or `installing` with none when the app is the device owner;
 * `blocked` when Android's Unknown sources is off; `failed` with the reason. `installed` is never
 * reported: Visor sees it when the frame reconnects with the new version code.
 */
export const FrameUpdateStateSchema = z.enum([
  'sent',
  'downloading',
  'downloaded',
  'waiting',
  'installing',
  'blocked',
  'failed',
  'installed',
]);

export type FrameUpdateState = z.infer<typeof FrameUpdateStateSchema>;

/** What a frame reports at `POST /api/frame/update`. */
export const FrameUpdateReportSchema = z.strictObject({
  versionCode,
  state: z.enum(['downloading', 'downloaded', 'waiting', 'installing', 'blocked', 'failed']),
  reason: z.optional(z.string().check(z.maxLength(200))),
});

export type FrameUpdateReport = z.infer<typeof FrameUpdateReportSchema>;

/** A frame's last update, for Settings, Frame. */
export const FrameUpdateStatusSchema = z.object({
  versionCode,
  versionName,
  state: FrameUpdateStateSchema,
  reason: z.optional(z.string().check(z.maxLength(200))),
  at: instant,
});

export type FrameUpdateStatus = z.infer<typeof FrameUpdateStatusSchema>;

/** What a frame says of its own build: its version code and its signing certificate. */
export type FrameBuild = { build?: number | undefined; signer?: string | undefined };

/**
 * Why Visor's APK can't go to a frame, or nothing when it can. Android installs an update only when
 * it's signed by the same certificate and its version code isn't lower; Visor asks for a higher one
 * unless the owner chose to reinstall the same.
 */
export const frameUpdateRefusal = (
  frame: FrameBuild & { online: boolean },
  app: FrameApp | undefined,
  reinstall = false,
): string | undefined => {
  if (!app) return 'Add the frame app’s APK first.';

  if (frame.build === undefined || !frame.signer)
    return 'This frame hasn’t said which build it runs. Updates need the native app with updates, installed over USB once.';

  if (frame.signer !== app.signer)
    return 'Android installs an update only when it’s signed with the same key as the app on the frame, and this APK isn’t.';

  if (app.versionCode < frame.build)
    return 'This APK is older than the app on the frame, and Android won’t install an older version over a newer one.';

  if (app.versionCode === frame.build && !reinstall) return 'The frame already runs this version.';

  if (!frame.online) return 'The frame is offline.';

  return undefined;
};
