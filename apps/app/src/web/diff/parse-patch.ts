import { parsePatchFiles } from '@pierre/diffs';
import { withHighlightLanguage } from '@visor/editor/code-view/highlight-language';

export const parsePatch = (patch: string) =>
  parsePatchFiles(patch, { throwOnError: true }).flatMap((file) =>
    file.files.map(withHighlightLanguage),
  );
