import {
  applyCodeEdits,
  type CodeEdit,
  type CodeFile,
  type CodeReplaceFile,
  type CodeReplaceResult,
} from '@visor/shared/code/code';
import { errorText } from '@visor/ui/api';

import type { FilePick } from './replace-plan';

type Problem = { path: string; reason: keyof typeof SKIPPED | 'failed'; detail?: string };

// What can be said of a file that wasn't touched, for one file and for several.
const SKIPPED = {
  unsaved: ['has unsaved edits', 'have unsaved edits'],
  changed: ['changed on disk', 'changed on disk'],
  long: ['has a line too long to replace here', 'have lines too long to replace here'],
  unavailable: ['is binary or over 2 MB', 'are binary or over 2 MB'],
} as const;

/** How Visor reaches files and whatever shows them. */
export type ReplaceAccess = {
  read: (path: string) => Promise<CodeFile>;
  isDirty: (path: string) => boolean;
  write: (files: readonly CodeReplaceFile[]) => Promise<CodeReplaceResult[]>;
  saved: (file: Extract<CodeFile, { text: string }>) => void;
};

/** A file's change, ready to send: the text it starts from and what that becomes. */
type Prepared = { change: CodeReplaceFile; before: string; after: string };

export type ReplaceOutcome = {
  replaced: number;
  files: number;
  problems: Problem[];
  /** The way back for what changed, from the revisions it left. */
  undo: Prepared[];
};

const lineStarts = (text: string) => {
  const starts = [0];

  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts.push(at + 1);

  return starts;
};

// FFF shows the first 512 bytes of a line, up to the end of a character.
const wasCutShort = (shown: string) => new TextEncoder().encode(shown).length >= 508;

/**
 * The edits, if each match's line is still what the preview showed, so what's written is what was
 * looked at. Line endings stay out of it: only the matched text changes, so a CRLF file stays one.
 */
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

const prepare = async (pick: FilePick, access: ReplaceAccess): Promise<Prepared | Problem> => {
  const { path } = pick;

  try {
    const file = await access.read(path);

    if (!('text' in file)) return { path, reason: 'unavailable' };

    const edits = editsFor(file.text, pick);

    if (typeof edits === 'string') return { path, reason: edits };

    return {
      change: { path, revision: file.revision, edits },
      before: file.text,
      after: applyCodeEdits(file.text, edits),
    };
  } catch (failure) {
    return { path, reason: 'failed', detail: errorText(failure) };
  }
};

const undoEdits = ({ change: { edits }, before }: Prepared) => {
  let shift = 0;

  return edits.map(({ from, to, text }) => {
    const start = from + shift;

    shift += text.length - (to - from);

    return { from: start, to: start + text.length, text: before.slice(from, to) };
  });
};

const reverse = (prepared: Prepared, revision: string): Prepared => ({
  change: { path: prepared.change.path, revision, edits: undoEdits(prepared) },
  before: prepared.after,
  after: prepared.before,
});

// Reading took a moment, so a file edited meanwhile drops out here, as late as can be.
const writeAll = async (
  prepared: readonly Prepared[],
  access: ReplaceAccess,
  earlier: readonly Problem[] = [],
): Promise<ReplaceOutcome> => {
  const unsaved = prepared.filter(({ change }) => access.isDirty(change.path));
  const ready = prepared.filter(({ change }) => !access.isDirty(change.path));
  const byPath = new Map(ready.map((item) => [item.change.path, item]));
  const results = ready.length ? await access.write(ready.map(({ change }) => change)) : [];

  const outcome: ReplaceOutcome = {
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
    } else if (result.reason === 'changed')
      outcome.problems.push({ path: result.path, reason: 'changed' });
    else outcome.problems.push({ path: result.path, reason: 'failed', detail: result.message });
  }

  return outcome;
};

const isProblem = (item: Prepared | Problem): item is Problem => 'reason' in item;

const isPrepared = (item: Prepared | Problem): item is Prepared => 'change' in item;

/** Reads each file, checks it against the preview and writes it. Each file goes or fails alone. */
export const applyReplace = async (picks: readonly FilePick[], access: ReplaceAccess) => {
  const { isDirty } = access;
  const unsaved = picks.filter(({ path }) => isDirty(path));
  const others = picks.filter(({ path }) => !isDirty(path));
  const prepared = await Promise.all(others.map((pick) => prepare(pick, access)));

  return writeAll(prepared.filter(isPrepared), access, [
    ...unsaved.map(({ path }) => ({ path, reason: 'unsaved' as const })),
    ...prepared.filter(isProblem),
  ]);
};

/** Puts back the text from before, for files still as the replace left them. */
export const undoReplace = (undo: readonly Prepared[], access: ReplaceAccess) =>
  writeAll(undo, access);

const named = (paths: readonly string[]) => paths.join(', ');

const skippedText = (problems: readonly Problem[]) =>
  (Object.keys(SKIPPED) as (keyof typeof SKIPPED)[]).flatMap((reason) => {
    const paths = problems.filter((item) => item.reason === reason).map(({ path }) => path);
    const [one, several] = SKIPPED[reason];

    return paths.length
      ? [`Skipped ${named(paths)}, which ${paths.length > 1 ? several : one}.`]
      : [];
  });

const filesText = (files: number) => (files === 1 ? '1 file' : `${files} files`);

/** What happened, plainly, naming every file that didn't change. */
export const outcomeText = (verb: 'Replaced' | 'Undid', outcome: ReplaceOutcome) => {
  const { replaced, files, problems } = outcome;

  const failed = problems.flatMap(({ path, reason, detail }) =>
    reason === 'failed' ? [`Couldn’t change ${path}: ${detail}`] : [],
  );

  return [
    files ? `${verb} ${replaced} in ${filesText(files)}.` : 'Nothing changed.',
    ...skippedText(problems),
    ...failed,
  ].join(' ');
};
