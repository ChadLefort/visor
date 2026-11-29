import * as z from 'zod/mini';

const path = z.string().check(z.maxLength(4096));

export const FolderQuerySchema = z.object({ q: z._default(path, '') });

export const FolderPathSchema = z.object({ path: path.check(z.minLength(1)) });

export type FolderSuggestion = { path: string; label: string };
