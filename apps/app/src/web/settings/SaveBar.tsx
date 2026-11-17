import type { SettingId } from '@visor/shared/settings';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import type { FC, ReactNode } from 'react';

import { useDesktopRestart } from '@/web/commands/useDesktopMenu';
import { PINNED_BAR } from '@/web/shared/layout/pinned-bar';

import { SECTIONS } from './sections';

type SaveBarProps = {
  /** What the bar saves, as its region's name. */
  name: string;
  saveLabel: string;
  status: string | undefined;
  error?: string | false | null;
  saving: boolean;
  canDiscard: boolean;
  canSave: boolean;
  onDiscard: () => void;
  /** Without it, Save submits the form around the bar. */
  onSave?: () => void;
  /** Actions before Discard. */
  children?: ReactNode;
};

/** Save and Discard for edits that save together, pinned in view. */
export const SaveBar: FC<SaveBarProps> = (props) => {
  const { saving, onDiscard, onSave } = props;

  return (
    <div className="settings-save" role="region" aria-label={props.name} {...PINNED_BAR}>
      <span className="settings-save-status" role="status">
        {saving ? 'Saving…' : props.status}
      </span>
      {props.error && <ErrorNotice>{props.error}</ErrorNotice>}
      <div className="settings-actions">
        {props.children}
        <Button
          className="button button-quiet"
          onPress={onDiscard}
          isDisabled={saving || !props.canDiscard}
        >
          Discard
        </Button>
        <Button
          className="button button-primary"
          type={onSave ? 'button' : 'submit'}
          onPress={onSave}
          isDisabled={saving || !props.canSave}
        >
          {saving ? 'Saving...' : props.saveLabel}
        </Button>
      </div>
    </div>
  );
};

// What the bar names, so a page with switches that save at once says which fields it holds.
const LABELS = new Map<string, string>([
  ...SECTIONS.flatMap(({ settings }) => settings.map(({ id, label }) => [id, label] as const)),
  ['jiraBoard', 'Jira workflow'],
  ['sidebarOrder', 'Rail order'],
  ['calendarStyles', 'Calendar colors and icons'],
  ['managedPortRange', 'Ports'],
  ['instances', 'Other instances'],
  ['instanceColor', 'Badge'],
  ['instanceIcon', 'Badge'],
]);

const unsavedNames = (edited: readonly SettingId[], editor: boolean) => {
  const names = edited.map((id) => LABELS.get(id));

  if (editor) names.push(LABELS.get('editor.preferred'));

  return names.every((name) => name !== undefined) ? [...new Set(names)] : [];
};

// British English, so the bar lists names without a serial comma, as it always has.
const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

type SettingsSaveBarProps = {
  saving: boolean;
  switching: boolean;
  dirty: boolean;
  /** The settings the draft changed, and whether the editor preference changed too. */
  edited: readonly SettingId[];
  editorEdited: boolean;
  saved: boolean;
  error: string | false | null | undefined;
  changedElsewhere: boolean;
  restartRequired: boolean;
  onCancel: () => void;
  onSave: () => void;
};

// What the bar says, naming the fields with changes when there are few and each has a label; a save
// that needs a restart says so, where the owner saved it.
const saveStatus = ({
  dirty,
  edited,
  editorEdited,
  saved,
  restartRequired,
}: SettingsSaveBarProps) => {
  const names = unsavedNames(edited, editorEdited);

  if (dirty)
    return names.length && names.length < 4 ? `Unsaved: ${LIST.format(names)}` : 'Unsaved changes';

  if (!saved) return undefined;

  return restartRequired
    ? "Saved. Restart Visor's backend to apply it."
    : 'Saved. No tasks were started or resumed.';
};

/** The bar for the page's draft of settings. */
export const SettingsSaveBar: FC<SettingsSaveBarProps> = (props) => {
  const { saving, dirty, saved, restartRequired, changedElsewhere } = props;
  const restart = useDesktopRestart();

  return (
    <SaveBar
      name="Save settings"
      saveLabel="Save changes"
      status={saveStatus(props)}
      error={props.error}
      saving={saving}
      canDiscard={dirty || changedElsewhere}
      canSave={!props.switching && dirty && !changedElsewhere}
      onDiscard={props.onCancel}
      onSave={props.onSave}
    >
      {restart && saved && !dirty && !saving && restartRequired && (
        <Button className="button button-quiet" onPress={() => restart()}>
          Restart backend
        </Button>
      )}
    </SaveBar>
  );
};
