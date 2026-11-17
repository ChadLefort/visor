import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import type { FC } from 'react';

import type { EditorSave } from './editor-save';

/** The host's Save, mirrored in focus mode's bar, with what it said about the last save. */
export const FocusSave: FC<{ save: EditorSave }> = ({ save }) => (
  <div className="markdown-editor-save">
    <span className="markdown-editor-save-status" role="status">
      {save.status}
    </span>
    <Button className="button button-primary" isDisabled={!save.canSave} onPress={save.run}>
      {save.label}
    </Button>
  </div>
);

/** Why the last save failed, under focus mode's bar, so the owner sees it without leaving. */
export const FocusSaveError: FC<{ save: EditorSave | undefined }> = ({ save }) =>
  save?.error ? <ErrorNotice>{save.error}</ErrorNotice> : null;
