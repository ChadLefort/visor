import { join } from 'node:path';

import { BuildVersionSchema, describeBuild, knownCommit } from '@visor/shared/build-version';
import * as z from 'zod/mini';

const RecordSchema = z.object({ visorBuild: BuildVersionSchema });

/** What `builtFrom` says of a backend run from a checkout, which has no build record. */
export const FROM_SOURCE = 'from source';

/** What `builtFrom` says of a build record it can't read. */
export const UNRECORDED = 'unrecorded';

/** The short commit of the checkout holding `folder`, or undefined when git can't say. */
export const checkoutCommit = async (folder: string) => {
  try {
    const git = Bun.spawn(['git', '-C', folder, 'rev-parse', '--short=9', 'HEAD'], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'ignore',
    });

    const [stdout, exitCode] = await Promise.all([new Response(git.stdout).text(), git.exited]);

    return exitCode === 0 ? knownCommit(stdout.trim()) : undefined;
  } catch {
    // No git on this machine reads the same as no checkout.

    return undefined;
  }
};

/**
 * Which build this backend runs, as the app's `build.json` beside its resources records it: its
 * version and commit, like `0.1.0 (abc123def)`. Run from a checkout there's no record.
 */
export const builtFrom = async (resourcesPath: string) => {
  const file = Bun.file(join(resourcesPath, '..', 'build.json'));

  if (!(await file.exists())) return FROM_SOURCE;

  const record = RecordSchema.safeParse(await file.json().catch(() => undefined));

  return record.success ? describeBuild(record.data.visorBuild) : UNRECORDED;
};
