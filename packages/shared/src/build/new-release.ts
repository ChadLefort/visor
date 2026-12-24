import * as z from 'zod/mini';

import { WebUrlSchema } from '../wire';

export const NewReleaseSchema = z.object({
  title: z.string(),
  url: WebUrlSchema,
  command: z.optional(z.string()),
});

export type NewRelease = z.infer<typeof NewReleaseSchema>;

export const RELEASE_CHECK = {
  label: 'Say when a new version is out',
  note: 'Asks GitHub for the latest release when Visor starts and once a day.',
  link: 'Release notes',
};
