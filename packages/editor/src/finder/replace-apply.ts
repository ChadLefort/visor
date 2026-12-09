import { applyCodeEdits } from '@visor/shared/code/code';
import type { CodeEdit } from '@visor/shared/code/code';
import { errorText } from '@visor/ui/api';

import { problemsText, writeFileEdits } from '../file-editor/file-edits';
import type { EditOutcome, FileAccess, PreparedEdit, Problem } from '../file-editor/file-edits';
import { lineStarts } from '../file-editor/text-edits';
import type { FilePick } from './replace-plan';

// FFF shows the first 512 bytes of a line, up to the end of a character.
const wasCutShort = (shown: string) => new TextEncoder().encode(shown).length >= 508;

const editsFor = (text: string, { matches }: FilePick) => {
  const starts = lineStarts(text);
  const edits: CodeEdit[] = [];

  for (const { line, text: shown, start, end, next } of matches) {
    const from = starts[line - 1];

    if (from === undefined) return 'changed';

    const stop = starts[line];
    const full = text.slice(from, stop === undefined ? text.length : stop - 1).replace(/\r$/, '');

    if (full !== shown) return full.startsWith(shown) && wasCutShort(shown) ? 'long' : 'changed';

    edits.push({ from: from + start, to: from + end, text: next });
  }

  return edits.toSorted((a, b) => a.from - b.from);
};

const prepare = async (pick: FilePick, access: FileAccess): Promise<PreparedEdit | Problem> => {
  const { path } = pick;

  try {
    const file = await access.read(path);

    if (!('text' in file)) return { path, reason: 'failed', detail: file.unavailable };

    const edits = editsFor(file.text, pick);

    if (typeof edits === 'string') return { path, reason: edits };

    return {
      change: { path, revision: file.revision, edits },
      before: file.text,
      after: applyCodeEdits(file.text, edits),
    };
  } catch (error) {
    return { path, reason: 'failed', detail: errorText(error) };
  }
};

const isProblem = (item: PreparedEdit | Problem): item is Problem => 'reason' in item;

const isPrepared = (item: PreparedEdit | Problem): item is PreparedEdit => 'change' in item;

export const applyReplace = async (picks: readonly FilePick[], access: FileAccess) => {
  const { isDirty } = access;
  const unsaved = picks.filter(({ path }) => isDirty(path));
  const others = picks.filter(({ path }) => !isDirty(path));
  const prepared = await Promise.all(others.map((pick) => prepare(pick, access)));

  return writeFileEdits(prepared.filter(isPrepared), access, [
    ...unsaved.map(({ path }) => ({ path, reason: 'unsaved' as const })),
    ...prepared.filter(isProblem),
  ]);
};

const filesText = (files: number) => (files === 1 ? '1 file' : `${files} files`);

export const outcomeText = (verb: 'Replaced' | 'Undid', outcome: EditOutcome) => {
  const { replaced, files, problems } = outcome;
  const summary = files ? `${verb} ${replaced} in ${filesText(files)}.` : 'Nothing changed.';
  const skipped = problemsText(problems);

  return skipped ? `${summary} ${skipped}` : summary;
};
