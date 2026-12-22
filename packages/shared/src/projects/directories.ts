import * as z from 'zod/mini';

const path = z.string().check(z.maxLength(4096));

export const DirectoryQuerySchema = z.object({ q: z._default(path, '') });

export const DirectoryPathSchema = z.object({ path: path.check(z.minLength(1)) });

export const DirectorySuggestionSchema = z.object({ path: z.string(), label: z.string() });

export type DirectorySuggestion = z.infer<typeof DirectorySuggestionSchema>;

export const DIRECTORY_SEARCH = {
  first: '~/',
  wait: 150,
  hint: "Type a directory's path, like ~/homelab.",
};

export const matchingDirectories = (directories: DirectorySuggestion[], typed: string) => {
  const text = typed.trim().toLowerCase();

  return directories.filter(
    (directory) =>
      directory.label.toLowerCase().startsWith(text) ||
      directory.path.toLowerCase().startsWith(text),
  );
};
