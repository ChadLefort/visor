import { randomUUID } from 'node:crypto';
import { existsSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';

import lockfile from 'proper-lockfile';

/** Writes through a temporary file and a rename, so readers never see a half-written file. */
export const writeJsonFile = (
  path: string,
  data: Record<string, unknown>,
  mode = 0o600,
): boolean => {
  const temporaryPath = `${path}.${randomUUID()}.tmp`;

  try {
    writeFileSync(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, { mode });
    renameSync(temporaryPath, path);

    return true;
  } catch {
    // The caller gets false if the atomic JSON write fails.

    try {
      if (existsSync(temporaryPath)) unlinkSync(temporaryPath);
    } catch {
      // Best-effort cleanup after a failed write.
    }

    return false;
  }
};

/**
 * A lock whose holder crashed is taken over after 30 seconds; a live holder refreshes it every 10,
 * so a long command keeps it.
 */
export const HELD_LOCK = { stale: 30_000, update: 10_000 } as const;

/** Waits up to about a minute for another visor to finish with a machine-wide lock. */
export const SHARED_LOCK_RETRIES = { retries: 60, minTimeout: 100, maxTimeout: 1000 } as const;

export const withJsonFileLock = async <T>(
  path: string,
  callback: (throwIfCompromised: () => void) => Promise<T>,
): Promise<T | null> => {
  let compromisedError: Error | null = null;
  let release: () => Promise<void>;

  const throwIfCompromised = () => {
    if (compromisedError) throw compromisedError;
  };

  try {
    release = await lockfile.lock(path, {
      realpath: false,
      ...HELD_LOCK,
      retries: {
        retries: 10,
        factor: 2,
        minTimeout: 20,
        maxTimeout: 2_000,
        randomize: true,
      },
      onCompromised: (error) => {
        compromisedError = error;
      },
    });
  } catch {
    // Another process holds the lock; the caller treats the update as unavailable.
    return null;
  }

  try {
    throwIfCompromised();

    const result = await callback(throwIfCompromised);

    throwIfCompromised();

    return result;
  } catch (error) {
    // A lost lock leaves the update unavailable too; the callback's own failures are the caller's.
    if (compromisedError && error === compromisedError) return null;

    throw error;
  } finally {
    await release().catch(
      () => /* Keep the update result if releasing an already failed lease also fails. */ undefined,
    );
  }
};
