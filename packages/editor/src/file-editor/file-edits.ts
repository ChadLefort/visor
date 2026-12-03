import type { CodeFile } from '@visor/shared/code/code';

import { saveCodeFile } from '../queries';
import { applyTextEdits } from './text-edits';
import type { FileEdits } from './text-edits';

export type OtherFiles = {
  read: (path: string) => Promise<CodeFile>;
  saved: (file: Extract<CodeFile, { text: string }>) => void;
};

type EditableFile = { path: string; text: string; revision: string; edits: FileEdits['edits'] };

export const readForEdits = async (files: OtherFiles, all: readonly FileEdits[]) => {
  const read = await Promise.all(
    all.map(async ({ path, edits }): Promise<EditableFile | string> => {
      try {
        const file = await files.read(path);

        return 'text' in file ? { path, text: file.text, revision: file.revision, edits } : path;
      } catch {
        return path;
      }
    }),
  );

  return {
    ready: read.filter((file) => typeof file !== 'string'),
    unreadable: read.filter((file) => typeof file === 'string'),
  };
};

export const saveFileEdits = async (
  directory: string,
  files: OtherFiles,
  ready: readonly EditableFile[],
  movedTo: (path: string) => string = (path) => path,
) => {
  const results = await Promise.all(
    ready.map(async ({ path, text, revision, edits }) => {
      try {
        files.saved(
          await saveCodeFile({
            folder: directory,
            path: movedTo(path),
            text: applyTextEdits(text, edits),
            revision,
          }),
        );

        return undefined;
      } catch {
        return path;
      }
    }),
  );

  return results.filter((path) => path !== undefined);
};
