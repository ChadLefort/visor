import * as z from 'zod/mini';

export const RexPromptIdSchema = z.string().check(z.regex(/^[0-9a-f]{16}$/));
