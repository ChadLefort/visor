import {
  closeSync,
  constants,
  fstatSync,
  ftruncateSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';

import { profileDirectories } from '~/server/database/profile-paths';

const LIMIT_BYTES = 10 * 1024 * 1024;
const CHECK_MS = 10 * 60 * 1000;

type RotationOptions = { fd?: number; limit?: number };

/**
 * Keeps backend.log under the limit, with the previous one as backend.log.1. The desktop app,
 * launchd and systemd open the file for appending and hand it to the daemon as its output, so the
 * daemon can't reopen it, and it's copied and truncated in place rather than renamed. Reading and
 * truncating are one synchronous step, so nothing this process logs can land between them and be
 * lost; only a child process writing to the inherited output in those few milliseconds can. The
 * backup is opened first and written last, so the step stays short. Output that isn't that file is
 * left alone.
 */
const rotateBackendLog = (root: string, { fd = 1, limit = LIMIT_BYTES }: RotationOptions = {}) => {
  const path = profileDirectories(root).backendLog;
  const output = fstatSync(fd);
  let log: number;

  try {
    log = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    // An unreadable log cannot be verified as safe to rotate.

    return;
  }

  try {
    const stat = fstatSync(log);

    if (stat.dev !== output.dev || stat.ino !== output.ino || stat.size < limit) return;

    const backup = openSync(
      `${path}.1`,
      constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
      0o600,
    );

    try {
      const lines = readFileSync(log);

      ftruncateSync(fd, 0);
      writeFileSync(backup, lines);
    } finally {
      closeSync(backup);
    }
  } finally {
    closeSync(log);
  }
};

export const keepBackendLogRotated = (root: string, options: RotationOptions = {}) => {
  const rotate = () => {
    try {
      rotateBackendLog(root, options);
    } catch {
      // The next check tries again.
    }
  };

  rotate();

  const timer = setInterval(rotate, CHECK_MS);

  timer.unref();

  return () => clearInterval(timer);
};
