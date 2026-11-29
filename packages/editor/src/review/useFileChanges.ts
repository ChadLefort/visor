import { useQueryClient } from '@tanstack/react-query';
import type { CodeChanges } from '@visor/shared/code/code';
import { useEffect, useEffectEvent } from 'react';

import { fileRemoved } from '../file-editor/session';
import type { FileSession } from '../file-editor/session';
import { useEditorHost } from '../host';
import { codeFileOptions, codeKeys } from '../queries';
import { refreshFromDisk } from './actions';

// Outside the hook: the React Compiler can't compile a dynamic import.
const refreshDiagnostics = (folder: string) =>
  void import('../lsp/sessions').then(({ refreshFolderDiagnostics }) =>
    refreshFolderDiagnostics(folder),
  );

export const useFileChanges = (session: FileSession, folder: string, path: string) => {
  const client = useQueryClient();
  const { watchFolderChanges } = useEditorHost();

  const heard = useEffectEvent(({ changed, removed, rescan }: CodeChanges) => {
    refreshDiagnostics(folder);

    for (const changedPath of changed) {
      void client.invalidateQueries({ queryKey: codeFileOptions(folder, changedPath).queryKey });
    }

    if (removed.includes(path)) fileRemoved(session);

    // Back as it was, a read wouldn't look like news, and it's been said to be gone.
    if (rescan || (session.status.gone && changed.includes(path))) void refreshFromDisk(session);

    if (rescan) void client.invalidateQueries({ queryKey: codeKeys.files(folder) });
  });

  useEffect(
    () => watchFolderChanges(folder, (changes) => heard(changes)),
    [folder, watchFolderChanges],
  );
};
