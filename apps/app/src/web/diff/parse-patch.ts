import { parsePatchFiles } from '@pierre/diffs';
import type { FileDiffMetadata } from '@pierre/diffs';
import { withHighlightLanguage } from '@visor/editor/code-view/highlight-language';
import type { GitFileChange } from '@visor/shared/git/git';

export const parsePatch = (patch: string) =>
  parsePatchFiles(patch, { throwOnError: true }).flatMap((file) =>
    file.files.map(withHighlightLanguage),
  );

export const FILE_CHANGES = {
  new: 'added',
  deleted: 'deleted',
  change: 'modified',
  'rename-pure': 'renamed',
  'rename-changed': 'renamed',
} as const satisfies Record<FileDiffMetadata['type'], GitFileChange['change']>;

const sum = (file: FileDiffMetadata, lines: 'additionLines' | 'deletionLines') =>
  file.hunks.reduce((total, hunk) => total + hunk[lines], 0);

export const asChange = (file: FileDiffMetadata): GitFileChange => ({
  path: file.name,
  ...(file.prevName === file.name ? {} : { oldPath: file.prevName }),
  change: FILE_CHANGES[file.type],
  added: sum(file, 'additionLines'),
  removed: sum(file, 'deletionLines'),
});
