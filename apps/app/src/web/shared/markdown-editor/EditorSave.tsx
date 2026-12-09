import { IconButton } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useKeyLabel } from '@visor/ui/keys/keymap';
import { Save } from 'lucide-react';
import type { FC } from 'react';

import type { EditorSave } from './editor-save';

const saveName = (save: EditorSave, key: string | undefined) => {
  const name = save.pending ? 'Saving' : 'Save';

  return key ? `${name} (${key})` : name;
};

export const FocusSave: FC<{ save: EditorSave }> = ({ save }) => {
  const key = useKeyLabel('editor.save');

  return (
    <>
      <span className="markdown-editor-save-status" role="status">
        {save.status}
      </span>
      <IconButton
        className="markdown-editor-save"
        label={saveName(save, key)}
        isDisabled={!save.canSave}
        onPress={save.run}
      >
        <Save size={16} />
        {save.canSave && <span className="markdown-editor-dirty" aria-hidden="true" />}
      </IconButton>
    </>
  );
};

export const FocusSaveError: FC<{ save: EditorSave | undefined }> = ({ save }) =>
  save?.error ? <ErrorNotice>{save.error}</ErrorNotice> : null;
