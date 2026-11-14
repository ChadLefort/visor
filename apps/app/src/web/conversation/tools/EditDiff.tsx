import { MultiFileDiff, PatchDiff } from '@pierre/diffs/react';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { type FC, useMemo } from 'react';

import { parsePatch } from '@/web/diff/parse-patch';

import type { FileEdit } from '../presentation';
import '@visor/editor/code-view/assets/diff.css';
import '../assets/edit-diff.css';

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

type EditDiffProps = { path: string; edits: FileEdit[]; patch?: string };

const readablePatch = (patch: string | undefined) => {
  try {
    return patch && parsePatch(patch).length === 1 ? patch : undefined;
  } catch {
    return undefined;
  }
};

// A snippet seldom ends a line, which a diff would flag as a missing newline at the end of the file.
const lines = (text: string) => (text.endsWith('\n') ? text : `${text}\n`);

/**
 * An edit as the tool's patch, with the file's own line numbers. Failed edits and calls made before
 * patches were kept show each replacement as a diff of the text it found against what it wrote.
 */
export const EditDiff: FC<EditDiffProps> = ({ path, edits, patch }) => {
  const syntax = useSyntaxTheme();
  const options = useMemo(() => ({ ...SNIPPET_OPTIONS, ...syntax }), [syntax]);
  const patchOptions = useMemo(() => ({ ...PATCH_OPTIONS, ...syntax }), [syntax]);
  const readable = useMemo(() => readablePatch(patch), [patch]);

  if (readable)
    return (
      <div className="edit-diffs">
        <PatchDiff
          className="edit-diff"
          patch={readable}
          options={patchOptions}
          disableWorkerPool
        />
      </div>
    );

  return (
    <div className="edit-diffs">
      {edits.map((edit) => (
        <MultiFileDiff
          key={`${edit.before}\u0000${edit.after}`}
          className="edit-diff"
          oldFile={{ name: path, contents: lines(edit.before) }}
          newFile={{ name: path, contents: lines(edit.after) }}
          options={options}
          disableWorkerPool
        />
      ))}
    </div>
  );
};
