import * as z from 'zod/mini';

export const MAX_UPLOADS = 10;
export const TOO_MANY_UPLOADS = `Attach up to ${MAX_UPLOADS} files.`;

export const UploadedFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number(),
  path: z.string(),
});

export type UploadedFile = z.infer<typeof UploadedFileSchema>;

// oxlint-disable-next-line visor/comments -- Settings, not this schema, clears terminal uploads
/** A terminal's upload belongs to no conversation, so it's kept apart, where Settings can clear it. */
export const UploadQuerySchema = z.object({
  name: z.string(),
  terminal: z.optional(z.literal('1')),
});

export const TerminalUploadsSchema = z.object({ files: z.int(), bytes: z.int() });

export type TerminalUploads = z.infer<typeof TerminalUploadsSchema>;

// Not formatBytes: the size is written into the message, in the shape FILE_LINE reads back.
export const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;

  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

export const UPLOAD_ID = /^[a-f0-9]{32}$/;

// One line per file, which Visor reads to find it and the app turns back into a chip.
const FILE_LINE = new RegExp(
  `^📎 .+ \\((\\d+(?:\\.\\d)? [KM]?B)\\) (\\/.*\\/uploads\\/(${UPLOAD_ID.source.slice(1, -1)})\\/([^/\\n]+))$`,
  'u',
);

export const withFiles = (text: string, files: UploadedFile[]) =>
  [text, files.map((file) => `📎 ${file.name} (${formatSize(file.size)}) ${file.path}`).join('\n')]
    .filter(Boolean)
    .join('\n\n');

type MessageFile = { id: string; name: string; size: string; path: string };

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
