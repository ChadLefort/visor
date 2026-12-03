import type { EditorId, EditorSelection } from '@visor/shared/code/editor';
import { errorText } from '@visor/ui/api';
import { useState } from 'react';

import { useEditorQuery } from './preferences';

const LABELS = {
  system: 'Open with default app',
  vscode: 'Open in VS Code',
  zed: 'Open in Zed',
  neovim: 'Open in Neovim',
};

const editorLabel = (editor?: EditorId) => (editor ? LABELS[editor] : 'Open in editor');

export const useEditorLaunch = () => {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const { native, query } = useEditorQuery();
  const editor = query.data?.preferences.editor;
  const label = editorLabel(editor);

  const open = (target: EditorSelection) => {
    if (!native) return;

    setPending(true);
    setError('');
    void native
      .open(target)
      .catch((error: unknown) => setError(errorText(error)))
      .finally(() => setPending(false));
  };

  return { native, editor, label, open, error, pending, dismiss: () => setError('') };
};
