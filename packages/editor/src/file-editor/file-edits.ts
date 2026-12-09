import type { QueryClient } from '@tanstack/react-query';
import { applyCodeEdits } from '@visor/shared/code/code';
import type { CodeFile, CodeReplaceFile, CodeReplaceResult } from '@visor/shared/code/code';
import { objectKeys } from '@visor/shared/object-keys';
import { errorText } from '@visor/ui/api';

import { codeFileOptions, replaceInCodeFiles } from '../queries';
import { draftKey, isDraftDirty } from './drafts';
import { codeEditsFor } from './text-edits';
import type { FileEdits } from './text-edits';

export type FileAccess = {
  read: (path: string) => Promise<CodeFile>;
  isDirty: (path: string) => boolean;
  write: (files: readonly CodeReplaceFile[]) => Promise<CodeReplaceResult[]>;
  saved: (file: Extract<CodeFile, { text: string }>) => void;
};

export const fileAccess = (
  client: QueryClient,
  directory: string,
  saved: FileAccess['saved'],
): FileAccess => ({
  read: (path) => client.query({ ...codeFileOptions(directory, path), staleTime: 0 }),
  isDirty: (path) => isDraftDirty(draftKey(directory, path)),
  write: (files) => replaceInCodeFiles(directory, files),
  saved,
});

const SKIPPED = {
  unsaved: ['has unsaved edits', 'have unsaved edits'],
  changed: ['changed on disk', 'changed on disk'],
  long: ['has a line too long to replace here', 'have lines too long to replace here'],
} as const;

export type Problem = { path: string; reason: keyof typeof SKIPPED | 'failed'; detail?: string };

export type PreparedEdit = { change: CodeReplaceFile; before: string; after: string };

export type EditOutcome = {
  replaced: number;
  files: number;
  problems: Problem[];
  undo: PreparedEdit[];
};

const prepareFile = async (
  access: FileAccess,
  { path, edits: textEdits }: FileEdits,
): Promise<PreparedEdit | Problem | undefined> => {
  try {
    const file = await access.read(path);

    if (!('text' in file)) return { path, reason: 'failed', detail: file.unavailable };

    const edits = codeEditsFor(file.text, textEdits);

    // oxlint-disable-next-line visor/comments -- empty write fails the whole batch downstream
    // A write with nothing in it would fail the whole batch it went in.
    if (!edits.length) return undefined;

    return {
      change: { path, revision: file.revision, edits },
      before: file.text,
      after: applyCodeEdits(file.text, edits),
    };
  } catch (error) {
    return { path, reason: 'failed', detail: errorText(error) };
  }
};

export const prepareFileEdits = async (access: FileAccess, all: readonly FileEdits[]) => {
  const read = await Promise.all(all.map((edits) => prepareFile(access, edits)));

  return {
    prepared: read.filter((item) => item !== undefined && 'change' in item),
    problems: read.filter((item) => item !== undefined && 'reason' in item),
  };
};

const reversedEdits = ({ change: { edits }, before }: PreparedEdit) => {
  let shift = 0;

  return edits.map(({ from, to, text }) => {
    const start = from + shift;

    shift += text.length - (to - from);

    return { from: start, to: start + text.length, text: before.slice(from, to) };
  });
};

const reverse = (prepared: PreparedEdit, revision: string): PreparedEdit => ({
  change: { path: prepared.change.path, revision, edits: reversedEdits(prepared) },
  before: prepared.after,
  after: prepared.before,
});

const writeReady = async (
  ready: readonly PreparedEdit[],
  access: FileAccess,
): Promise<CodeReplaceResult[]> => {
  if (!ready.length) return [];

  try {
    return await access.write(ready.map(({ change }) => change));
  } catch (error) {
    const message = errorText(error);

    return ready.map(({ change: { path } }): CodeReplaceResult => ({
      path,
      ok: false,
      reason: 'failed',
      message,
    }));
  }
};

export const writeFileEdits = async (
  prepared: readonly PreparedEdit[],
  access: FileAccess,
  earlier: readonly Problem[] = [],
): Promise<EditOutcome> => {
  const unsaved = prepared.filter(({ change }) => access.isDirty(change.path));
  const ready = prepared.filter(({ change }) => !access.isDirty(change.path));
  const byPath = new Map(ready.map((item) => [item.change.path, item]));
  const results = await writeReady(ready, access);

  const outcome: EditOutcome = {
    replaced: 0,
    files: 0,
    problems: [
      ...earlier,
      ...unsaved.map(({ change: { path } }) => ({ path, reason: 'unsaved' as const })),
    ],
    undo: [],
  };

  for (const result of results) {
    const change = byPath.get(result.path);

    if (!change) continue;

    if (result.ok) {
      outcome.replaced += change.change.edits.length;
      outcome.files += 1;
      outcome.undo.push(reverse(change, result.revision));
      access.saved({
        path: result.path,
        size: result.size,
        text: change.after,
        revision: result.revision,
      });
    } else if (result.reason === 'changed') {
      outcome.problems.push({ path: result.path, reason: 'changed' });
    } else outcome.problems.push({ path: result.path, reason: 'failed', detail: result.message });
  }

  return outcome;
};

const named = (paths: readonly string[]) => paths.join(', ');

const skippedText = (problems: readonly Problem[]) =>
  objectKeys(SKIPPED).flatMap((reason) => {
    const paths = problems.filter((item) => item.reason === reason).map(({ path }) => path);
    const [one, several] = SKIPPED[reason];

    return paths.length
      ? [`Skipped ${named(paths)}, which ${paths.length > 1 ? several : one}.`]
      : [];
  });

export const problemsText = (problems: readonly Problem[]) =>
  [
    ...skippedText(problems),
    ...problems.flatMap(({ path, reason, detail }) =>
      reason === 'failed' ? [`Couldn’t change ${path}: ${detail}`] : [],
    ),
  ].join(' ');
