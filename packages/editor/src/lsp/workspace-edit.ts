import type { FileEdits, TextEdit } from '../file-editor/text-edits';
import { relativePath } from './file-editor-lsp';

type DocumentChange = { kind?: string; textDocument?: { uri: string }; edits?: TextEdit[] };

/** What a server wants changed: by file, or as a list, which it uses if the client says it can. */
export type WorkspaceEdit = {
  changes?: Record<string, TextEdit[]>;
  documentChanges?: DocumentChange[];
};

const editsByUri = ({ changes, documentChanges }: WorkspaceEdit) => {
  if (!documentChanges) return Object.entries(changes ?? {});

  const byUri = new Map<string, TextEdit[]>();

  for (const { kind, textDocument, edits } of documentChanges) {
    // Making, moving or deleting a file, which half of an edit can't leave out.
    if (kind || !textDocument || !edits) return undefined;

    byUri.set(textDocument.uri, [...(byUri.get(textDocument.uri) ?? []), ...edits]);
  }

  return [...byUri];
};

/** A server's edits by project path, or nothing if any would land outside the project. */
export const fileEditsOf = (folder: string, edit: WorkspaceEdit | null | undefined) => {
  const entries = editsByUri(edit ?? {});

  if (!entries) return undefined;

  const files: FileEdits[] = [];

  for (const [uri, edits] of entries) {
    const path = relativePath(folder, uri);

    if (!path) return undefined;

    if (edits.length) files.push({ path, edits });
  }

  return files;
};
