import type { CodeFile } from '@visor/shared/code/code';

import { saveCodeFile } from '../queries';
import { applyTextEdits, type FileEdits } from './text-edits';

/** Reaching files that aren't the one open, for what changes more than that. */
export type OtherFiles = {
  read: (path: string) => Promise<CodeFile>;
  /** A file saved from here, which what's showing it needs to know about. */
  saved: (file: Extract<CodeFile, { text: string }>) => void;
};

/** A file as it was when a language server answered, which its edits' positions are about. */
type EditableFile = { path: string; text: string; revision: string; edits: FileEdits['edits'] };

/**
 * Reads what a language server's edits are about, at once. Saving from this with its revision means
 * that if anything changes it later, like an agent, that save stops rather than landing in the wrong
 * place.
 */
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

/** Writes the edits to those files, which may have moved since. Returns the ones that couldn't be. */
export const saveFileEdits = async (
  folder: string,
  files: OtherFiles,
  ready: readonly EditableFile[],
  movedTo: (path: string) => string = (path) => path,
) => {
  const results = await Promise.all(
    ready.map(async ({ path, text, revision, edits }) => {
      try {
        files.saved(
          await saveCodeFile({
            folder,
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
