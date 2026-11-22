import { parsePatchFiles } from '@pierre/diffs';
import type { EditDiffInput } from '@visor/shared/code/edit-diff';

// Highlighted for the file's language with changed words marked, like the review diffs.
const OPTIONS = {
  preferredHighlighter: 'shiki-js',
  diffStyle: 'unified',
  diffIndicators: 'classic',
  lineDiffType: 'word-alt',
  overflow: 'wrap',
  disableFileHeader: true,
} as const;

// The file itself isn't here to expand from, so the gap between two changes is only a gap.
const PATCH_OPTIONS = { ...OPTIONS, hunkSeparators: 'simple' } as const;

// A call's own text has no place in the file to number its lines from.
const SNIPPET_OPTIONS = { ...OPTIONS, expandUnchanged: true, disableLineNumbers: true } as const;

const readablePatch = (patch: string | undefined) => {
  try {
    return patch &&
      parsePatchFiles(patch, { throwOnError: true }).flatMap(({ files }) => files).length === 1
      ? patch
      : undefined;
  } catch {
    return undefined;
  }
};

// A snippet seldom ends a line, which a diff would flag as a missing newline at the end of the file.
const lines = (text: string) => (text.endsWith('\n') ? text : `${text}\n`);

/**
 * The diffs an edit draws, as Pierre takes them, the same on the server that colors them and in the
 * page that shows them: the tool's patch, with the file's own line numbers, or for failed edits and
 * calls made before patches were kept, each replacement's text against what it wrote.
 */
export const editDiffViews = ({ path, edits, patch, theme, themeType }: EditDiffInput) => {
  const syntax = { theme, themeType };
  const readable = readablePatch(patch);

  if (readable)
    return [{ kind: 'patch', patch: readable, options: { ...PATCH_OPTIONS, ...syntax } } as const];

  return edits.map(
    (edit) =>
      ({
        kind: 'files',
        oldFile: { name: path, contents: lines(edit.before) },
        newFile: { name: path, contents: lines(edit.after) },
        options: { ...SNIPPET_OPTIONS, ...syntax },
      }) as const,
  );
};

export type EditDiffView = ReturnType<typeof editDiffViews>[number];
