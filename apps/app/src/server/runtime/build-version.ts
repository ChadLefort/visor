import { join } from 'node:path';

import {
  BuildVersionSchema,
  describeBuild,
  isNewerVersion,
  knownCommit,
  releaseOf,
} from '@visor/shared/build/build-version';
import * as z from 'zod/mini';

import { captureGit } from '~/server/processes/git';

const RecordSchema = z.object({ visorBuild: BuildVersionSchema });

const checkoutCommit = async (directory: string) => {
  const result = await captureGit(['-C', directory, 'rev-parse', '--short=9', 'HEAD'], {
    stderr: 'ignore',
  }).catch(() => undefined);

  return result?.ok ? knownCommit(result.stdout.trim()) : undefined;
};

export const builtFrom = async (resourcesPath: string) => {
  const file = Bun.file(join(resourcesPath, '..', 'build.json'));

  if (!(await file.exists())) return (await checkoutCommit(resourcesPath)) ?? 'from source';

  const record = RecordSchema.safeParse(await file.json().catch(() => undefined));

  return record.success ? describeBuild(record.data.visorBuild) : 'unrecorded';
};

export const isNewerBuild = (backend: string | undefined, app: string) => {
  const [theirs, ours] = [releaseOf(backend), releaseOf(app)];

  return theirs !== undefined && ours !== undefined && isNewerVersion(theirs, ours);
};
