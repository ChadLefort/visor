import type { FrameApp } from '@visor/shared/frame-update';

import { shortDay } from './layout-editor';

/** The words Settings, Frame's Frame app card and its skeleton share. */
export const FRAME_APP_INTRO =
  'Visor sends this APK to a paired frame over its own connection. Android installs it after one tap on the frame, or by itself when the app is the frame’s device owner.';

// Like "430F70E2…050B": enough of the certificate's fingerprint to tell two keys apart.
export const shortFingerprint = (fingerprint: string) =>
  `${fingerprint.slice(0, 8).toUpperCase()}…${fingerprint.slice(-4).toUpperCase()}`;

/** What Visor holds, in one line. */
export const heldText = (app: FrameApp | undefined) =>
  app
    ? `${app.versionName} · build ${app.versionCode} · signed ${shortFingerprint(app.signer)} · added ${shortDay(app.uploadedAt)}`
    : 'No APK yet';
