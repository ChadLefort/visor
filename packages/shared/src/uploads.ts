import * as z from 'zod/mini';

export const MAX_UPLOADS = 10;
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** Upload bodies carry the file as base64, a third larger, plus its name. */
export const MAX_UPLOAD_BODY_BYTES = Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 4096;

/** A file kept for a message, at `path` under the profile's uploads folder. */
export const UploadedFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number(),
  path: z.string(),
});

export type UploadedFile = z.infer<typeof UploadedFileSchema>;

/**
 * A file to keep, its bytes as base64. A terminal's upload belongs to no conversation, so it's kept
 * apart, where Settings can clear it.
 */
export const UploadSchema = z.object({
  name: z.string(),
  data: z.string(),
  terminal: z.optional(z.boolean()),
});

/** How much the terminals' uploads hold. */
export const TerminalUploadsSchema = z.object({ files: z.int(), bytes: z.int() });

export type TerminalUploads = z.infer<typeof TerminalUploadsSchema>;

export type Upload = z.infer<typeof UploadSchema>;

// Not formatBytes: the size is written into the message, in the shape FILE_LINE reads back.
export const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;

  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

/** An upload's folder name, and a voice clip's: 32 hex characters. */
export const UPLOAD_ID = /^[a-f0-9]{32}$/;

// One line per file, which Visor reads to find it and the app turns back into a chip.
const FILE_LINE = new RegExp(
  `^📎 .+ \\((\\d+(?:\\.\\d)? [KM]?B)\\) (\\/.*\\/uploads\\/(${UPLOAD_ID.source.slice(1, -1)})\\/([^/\\n]+))$`,
  'u',
);

/** A message with its files listed after the text. */
export const withFiles = (text: string, files: UploadedFile[]) =>
  [text, files.map((file) => `📎 ${file.name} (${formatSize(file.size)}) ${file.path}`).join('\n')]
    .filter(Boolean)
    .join('\n\n');

type MessageFile = { id: string; name: string; size: string; path: string };

/** The files a message lists, and its text without them. */
export const messageFiles = (text: string) => {
  const files: MessageFile[] = [];

  const rest = text
    .split('\n')
    .filter((line) => {
      const match = FILE_LINE.exec(line);

      if (!match?.[1] || !match[2] || !match[3] || !match[4]) return true;

      files.push({ id: match[3], name: match[4], size: match[1], path: match[2] });

      return false;
    })
    .join('\n')
    .trim();

  return { text: rest, files };
};
