import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

const PackageJsonSchema = z.looseObject({
  name: z.string().optional(),
  packageManager: z.string().optional(),
  engines: z.looseObject({ node: z.string().optional() }).optional(),
  scripts: z.record(z.string(), z.string()).optional(),
  nx: z
    .looseObject({
      targets: z
        .record(
          z.string(),
          z.looseObject({ configurations: z.record(z.string(), z.unknown()).optional() }),
        )
        .optional(),
    })
    .optional(),
});

export type PackageJson = z.infer<typeof PackageJsonSchema>;

export const readPackageJson = (directory: string): PackageJson | null => {
  try {
    const parsed = PackageJsonSchema.safeParse(
      JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')),
    );

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};
