import { redirect } from '@tanstack/react-router';
import * as z from 'zod/mini';

import { sectionById } from './sections';

export const requireSection = ({ params }: { params: { section: string } }) => {
  if (!sectionById(params.section)) throw redirect({ to: '/settings', replace: true });
};

export const SectionSearchSchema = z.object({
  /** A setting search opened, which the page scrolls to and focuses; one that won't parse is dropped. */
  setting: z.catch(z.optional(z.string().check(z.maxLength(200))), undefined),
  /** The project Instructions and subagents shows, and the file open there. */
  project: z.catch(z.optional(z.string().check(z.maxLength(4096))), undefined),
  file: z.catch(z.optional(z.string().check(z.maxLength(300))), undefined),
});
