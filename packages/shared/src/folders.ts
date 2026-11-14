import * as z from 'zod/mini';

const path = z.string().check(z.maxLength(4096));

/** What the owner typed so far, for folders to suggest. */
export const FolderQuerySchema = z.object({ q: z._default(path, '') });

/** A folder the owner chose for a chat, to check before it's used. */
export const FolderPathSchema = z.object({ path: path.check(z.minLength(1)) });

export type FolderSuggestion = { path: string; label: string };
