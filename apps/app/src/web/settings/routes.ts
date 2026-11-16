import { redirect } from '@tanstack/react-router';
import { MemoryIdSchema } from '@visor/shared/memory';
import { param } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { sectionById } from './sections';

export const requireSection = ({ params }: { params: { section: string } }) => {
  if (!sectionById(params.section)) throw redirect({ to: '/settings', replace: true });
};

export const SectionSearchSchema = z.object({
  /** A setting search opened, which the page scrolls to and focuses; one that won't parse is dropped. */
  setting: z.catch(z.optional(z.string().check(z.maxLength(200))), undefined),
  /** The memory Settings, Memory has open, by its id. */
  memory: param(MemoryIdSchema),
  /** An open memory shows only its flagged entries. */
  entries: param(z.literal('flagged')),
});
