import { redirect } from '@tanstack/react-router';
import { MemoryIdSchema } from '@visor/shared/agents/memory';
import { OIDC_RETURN } from '@visor/shared/auth/auth';
import { MAX_DIRECTORY } from '@visor/shared/projects/projects';
import { param } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { sectionById } from './sections';

export const requireSection = ({ params }: { params: { section: string } }) => {
  if (!sectionById(params.section)) throw redirect({ to: '/settings', replace: true });
};

const OidcReturnSchema = z.enum(OIDC_RETURN);

export type OidcReturnState = z.infer<typeof OidcReturnSchema>;

export const SectionSearchSchema = z.object({
  setting: z.catch(z.optional(z.string().check(z.maxLength(200))), undefined),
  project: param(z.string().check(z.maxLength(MAX_DIRECTORY))),
  file: param(z.string().check(z.maxLength(300))),
  memory: param(MemoryIdSchema),
  entries: param(z.literal('flagged')),
  part: param(z.enum(['skills', 'mcp'])),
  oidc: param(OidcReturnSchema),
});
