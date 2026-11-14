import type { CodeFile } from '@visor/shared/code/code';
import { fileContext } from '@visor/shared/code/file-context';
import {
  conversationFolder,
  type FileMention,
  MAX_FILE_CONTEXT_BYTES,
} from '@visor/shared/code/file-mentions';
import { WorkflowControlError } from '@visor/shared/responses';
import type { Ticket } from '@visor/shared/types';

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

export type ContextFileReader = (folder: string, path: string) => Promise<CodeFile>;

/** Resolves references on the receiving instance, through its indexed-file read boundary. */
export const withFolderFileContext = async (
  read: ContextFileReader | undefined,
  folder: string | undefined,
  content: string,
  input: FileMention[] | undefined,
) => {
  if (!input?.length) return content;

  if (!folder || input.some((file) => file.folder !== folder))
    throw invalid('The conversation folder changed. Remove these files and attach them again.');

  if (!read) throw invalid('File inclusion is unavailable for this chat.');

  const paths = [...new Set(input.map((file) => file.path))];
  const files = await Promise.all(paths.map((path) => read(folder, path)));
  let size = 0;

  const context = files.map((file) => {
    if (!('text' in file)) throw invalid(`${file.path}: ${file.unavailable}`);

    size += Buffer.byteLength(file.text);

    if (size > MAX_FILE_CONTEXT_BYTES)
      throw invalid('Attached file context exceeds 64 KB. Choose fewer or smaller files.');

    return { path: file.path, content: file.text };
  });

  return [content, fileContext(context)].filter(Boolean).join('\n\n');
};

type FileContextSource = {
  snapshot: (key: string) => Promise<{ ticket: Ticket }>;
  code: { file: ContextFileReader };
};

export const withFileContext = async (
  app: FileContextSource,
  key: string,
  content: string,
  input: FileMention[] | undefined,
) => {
  const folder = input?.length ? conversationFolder((await app.snapshot(key)).ticket) : undefined;

  return withFolderFileContext(app.code.file, folder, content, input);
};
