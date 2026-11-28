import { createFileRoute, redirect } from '@tanstack/react-router';
import { lastCodeView } from '@visor/editor/browser/memory';
import { CodeViewSearchSchema } from '@visor/editor/browser/search';
import { FileEditor } from '@visor/editor/file-editor/load-editor';

import { CodeRoute } from '~/web/code/CodeRoute';

export const Route = createFileRoute('/_workspace/code')({
  validateSearch: CodeViewSearchSchema,
  // Opening Code without a folder or file returns to what it showed last.
  beforeLoad: ({ search }) => {
    const last = lastCodeView();

    if (!search.folder && !search.file && last)
      throw redirect({
        to: '/code',
        search: (previous) => ({ ...previous, ...last }),
        replace: true,
      });
  },
  // The editor, comments and Markdown previews load with the page, so none of them waits once it
  // shows.
  loader: async () => {
    await Promise.all([
      FileEditor.preload(),
      import('~/web/code/editor-host').then((module) => module.preloadEditorHost()),
    ]);
  },
  component: CodeRoute,
});
