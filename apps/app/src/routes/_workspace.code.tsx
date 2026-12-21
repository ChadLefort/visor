import { noop } from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { lastCodeView } from '@visor/editor/browser/memory';
import { CodeViewSearchSchema } from '@visor/editor/browser/search';
import { FileEditor } from '@visor/editor/file-editor/load-editor';
import {
  codeDirectoriesOptions,
  codeTreeOptions,
  shownCodeFileOptions,
} from '@visor/editor/queries';
import { currentSyntaxTheme } from '@visor/ui/themes/syntax';

import { CodeRoute } from '~/web/code/CodeRoute';

export const Route = createFileRoute('/_workspace/code')({
  validateSearch: CodeViewSearchSchema,
  loaderDeps: ({ search }) => ({ folder: search.folder, file: search.file }),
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
  loader: ({ context: { queryClient }, deps: { folder, file } }) => {
    void queryClient.query(codeDirectoriesOptions).catch(noop);

    if (folder) {
      void queryClient.query(codeTreeOptions(folder)).catch(noop);

      if (file) void queryClient.query(shownCodeFileOptions(folder, file)).catch(noop);
    }

    void import('@visor/editor/file-editor/file-syntax').then(({ preloadSyntaxWorker }) => {
      preloadSyntaxWorker(currentSyntaxTheme());
    });
    void FileEditor.preload();
    void import('~/web/code/editor-host').then((module) => module.preloadEditorHost());
  },
  component: CodeRoute,
});
