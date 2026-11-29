import * as z from 'zod/mini';

/** What a blocked pane is asking, as the server fingerprints it; respond refuses any other id. */
export const RexPromptIdSchema = z.string().check(z.regex(/^[0-9a-f]{16}$/));
