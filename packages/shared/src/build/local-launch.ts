import * as z from 'zod/mini';

import { BackendSignInSchema } from '../auth/backend-sign-in';
import { LOCAL_LAUNCH_ERRORS } from './desktop-runtime';

// oxlint-disable-next-line visor/comments -- `visor` 0.1.2 and older leave `started` out
/** `started`: this launch started the backend, rather than joining one that ran. */
export const LocalLaunchReplySchema = z.union([
  z.object({ ...BackendSignInSchema.shape, expiresAt: z.int(), started: z.optional(z.boolean()) }),
  z.object({ error: z.object({ code: z.enum(LOCAL_LAUNCH_ERRORS), message: z.string() }) }),
]);

export type LocalLaunchReply = z.infer<typeof LocalLaunchReplySchema>;
