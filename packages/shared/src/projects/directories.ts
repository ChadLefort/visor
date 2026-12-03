import * as z from 'zod/mini';

const path = z.string().check(z.maxLength(4096));

export const DirectoryQuerySchema = z.object({ q: z._default(path, '') });

export const DirectoryPathSchema = z.object({ path: path.check(z.minLength(1)) });

export type DirectorySuggestion = { path: string; label: string };
