import * as z from 'zod/mini';

import { ProviderIdSchema } from '../models/model-preferences';

/**
 * What a release build of the app says about itself, in its `app.json`. A checkout has none. Its
 * visor, built into the app, says what it can do through `visor capabilities`.
 */
export const AppManifestSchema = z.object({
  providers: z.optional(z.array(ProviderIdSchema)),
});

export type AppManifest = z.infer<typeof AppManifestSchema>;

export const parseAppManifest = (value: unknown): AppManifest | undefined => {
  const parsed = AppManifestSchema.safeParse(value);

  return parsed.success ? parsed.data : undefined;
};
