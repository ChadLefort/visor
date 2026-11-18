import { IconButton } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { keyLabel, useKeybindings } from '@visor/ui/keys/keymap';
import { Save } from 'lucide-react';
import type { FC } from 'react';

import type { EditorSave } from './editor-save';

const saveName = (save: EditorSave) => {
  const name = save.pending ? 'Saving' : 'Save';
  const key = keyLabel('editor.save');

  return key ? `${name} (${key})` : name;
};

/**
 * The host's Save, mirrored in focus mode's bar as an icon like the code editor's toolbar buttons,
 * with a dot for unsaved changes as a file's tab has, and what the host said about the last save.
 */
export const FocusSave: FC<{ save: EditorSave }> = ({ save }) => {
  useKeybindings();

  return (
    <>
      <span className="markdown-editor-save-status" role="status">
        {save.status}
      </span>
      <IconButton
        className="markdown-editor-save"
        label={saveName(save)}
        isDisabled={!save.canSave}
        onPress={save.run}
      >
        <Save size={16} />
        {save.canSave && <span className="markdown-editor-dirty" aria-hidden="true" />}
      </IconButton>
    </>
  );
};

/** Why the last save failed, under focus mode's bar, so the owner sees it without leaving. */
export const FocusSaveError: FC<{ save: EditorSave | undefined }> = ({ save }) =>
  save?.error ? <ErrorNotice>{save.error}</ErrorNotice> : null;
