import * as z from 'zod/mini';

import { ProviderIdSchema } from './setup';

/**
 * What a release build of the app says about itself, in its `app.json`. A checkout has none. Its
 * visor, built into the app, says what it can do through `visor capabilities`.
 */
export const AppManifestSchema = z.object({
  /** The model providers setup offers; unset offers them all. */
  providers: z.optional(z.array(ProviderIdSchema)),
});

export type AppManifest = z.infer<typeof AppManifestSchema>;

/** An `app.json`'s manifest, or undefined when it isn't one. */
export const parseAppManifest = (value: unknown): AppManifest | undefined => {
  const parsed = AppManifestSchema.safeParse(value);

  return parsed.success ? parsed.data : undefined;
};
