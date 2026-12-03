import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';

// oxlint-disable-next-line visor/comments
// Not write-file-atomic: it follows a link at the destination and reuses a guessable temporary
// name without O_EXCL, and some of these directories are ones a chat can write to. Not Bun.write
// either, which can neither create exclusively nor fsync.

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
