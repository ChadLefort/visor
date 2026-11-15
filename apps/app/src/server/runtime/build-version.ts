import { join } from 'node:path';

import { BuildVersionSchema, describeBuild } from '@visor/shared/build-version';
import * as z from 'zod/mini';

const RecordSchema = z.object({ visorBuild: BuildVersionSchema });

/**
 * Which build this backend runs, as the app's `build.json` beside its resources records it: its
 * version and commit, like `0.1.0 (abc123def)`. Run from a checkout there's no record.
 */
export const builtFrom = async (resourcesPath: string) => {
  const file = Bun.file(join(resourcesPath, '..', 'build.json'));

  if (!(await file.exists())) return 'from source';

  const record = RecordSchema.safeParse(await file.json().catch(() => undefined));

  return record.success ? describeBuild(record.data.visorBuild) : 'unrecorded';
};
