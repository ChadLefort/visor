import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

// Only the fields visor reads; the rest of a package.json passes through untouched.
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

/** The package.json in `directory`, or null when there's none visor can read. */
export const readPackageJson = (directory: string): PackageJson | null => {
  try {
    const parsed = PackageJsonSchema.safeParse(
      JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')),
    );

    return parsed.success ? parsed.data : null;
  } catch {
    // Missing, unreadable or malformed, like a file mid-merge with conflict markers: not a package.
    return null;
  }
};
