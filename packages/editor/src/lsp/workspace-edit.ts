import type { TextEdit } from 'vscode-languageserver-protocol';

import type { FileEdits } from '../file-editor/text-edits';
import { relativePath } from './uri';

type DocumentChange = { kind?: string; textDocument?: { uri: string }; edits?: TextEdit[] };

export type WorkspaceEdit = {
  changes?: Record<string, TextEdit[]>;
  documentChanges?: DocumentChange[];
};

const editsByUri = ({ changes, documentChanges }: WorkspaceEdit) => {
  if (!documentChanges) return Object.entries(changes ?? {});

  const byUri = new Map<string, TextEdit[]>();

  for (const { kind, textDocument, edits } of documentChanges) {
    if (kind || !textDocument || !edits) return undefined;

    byUri.set(textDocument.uri, [...(byUri.get(textDocument.uri) ?? []), ...edits]);
  }

  return [...byUri];
};

export const fileEditsOf = (directory: string, edit: WorkspaceEdit | null | undefined) => {
  const entries = editsByUri(edit ?? {});

  if (!entries) return undefined;

  const files: FileEdits[] = [];

  for (const [uri, edits] of entries) {
    const path = relativePath(directory, uri);

    if (!path) return undefined;

    if (edits.length) files.push({ path, edits });
  }

  return files;
};
