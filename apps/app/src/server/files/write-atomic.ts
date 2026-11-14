import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';

// Not write-file-atomic: it follows a link at the destination and reuses a guessable temporary
// name without O_EXCL, and some of these folders are ones a chat can write to. Not Bun.write
// either, which can neither create exclusively nor fsync.

/**
 * Writes beside `path` under a fresh name, made exclusively so a link left there is never written
 * through, syncs it and renames it over `path`, which replaces a link there rather than following
 * it. A crash leaves the old file or the new one, never half of one.
 */
export const writeFileAtomic = async (
  path: string,
  contents: string | Uint8Array,
  mode = 0o600,
) => {
  const temporary = `${path}.${randomUUID()}.tmp`;

  try {
    const handle = await open(temporary, 'wx', mode);

    try {
      await handle.writeFile(contents);
      await handle.sync();
    } finally {
      await handle.close();
    }

    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });

    throw error;
  }
};

/** The same, for a caller whose writes must land in the order it makes them. */
export const writeFileAtomicSync = (path: string, contents: string | Uint8Array, mode = 0o600) => {
  const temporary = `${path}.${randomUUID()}.tmp`;

  try {
    const descriptor = openSync(temporary, 'wx', mode);

    try {
      writeFileSync(descriptor, contents);
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }

    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });

    throw error;
  }
};
