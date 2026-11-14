import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export const assertBundleDirectory = async (path: string) => {
  const stat = await lstat(path);

  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`Bundle directory must not be a link: ${path}`);
  }
};

// codesign writes inside the bundle too, so checking only Info.plist would leave an escape.
export const inspectBundleFiles = async (path: string): Promise<void> => {
  await assertBundleDirectory(path);
  await Promise.all(
    (await readdir(path)).map(async (name) => {
      const child = join(path, name);
      const stat = await lstat(child);

      if (stat.isDirectory()) {
        await inspectBundleFiles(child);

        return;
      }

      if (!stat.isFile() || stat.nlink !== 1) {
        throw new Error(`Bundle contains a link or special file: ${child}`);
      }
    }),
  );
};
