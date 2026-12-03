import { createFileRoute, redirect } from '@tanstack/react-router';
import { lastCodeView } from '@visor/editor/browser/memory';
import { CodeViewSearchSchema } from '@visor/editor/browser/search';
import { FileEditor } from '@visor/editor/file-editor/load-editor';
import { currentSyntaxTheme } from '@visor/ui/themes/syntax';

import { CodeRoute } from '~/web/code/CodeRoute';

export const Route = createFileRoute('/_workspace/code')({
  validateSearch: CodeViewSearchSchema,
  beforeLoad: ({ search }) => {
    const last = lastCodeView();

    if (!search.folder && !search.file && last) {
      throw redirect({
        to: '/code',
        search: (previous) => ({ ...previous, ...last }),
        replace: true,
      });
    }
  },
  loader: async () => {
    void import('@visor/editor/file-editor/file-syntax').then(({ preloadSyntaxWorker }) => {
      preloadSyntaxWorker(currentSyntaxTheme());
    });
    await Promise.all([
      FileEditor.preload(),
      import('~/web/code/editor-host').then((module) => module.preloadEditorHost()),
    ]);
  },
  component: CodeRoute,
});
