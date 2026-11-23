import { useBlocker } from '@tanstack/react-router';
import type { Session } from '@visor/shared/auth';
import type { SettingId, SettingsSnapshot } from '@visor/shared/settings';
import { Button, Modal } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, type ReactNode, useState } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { useDesktopRestart } from '@/web/commands/useDesktopMenu';
import { PINNED_BAR } from '@/web/shared/layout/pinned-bar';

import { draftOver, editedSettings } from './draft';
import { SettingsDraftContext } from './draft-context';
import { type SectionProps, SECTIONS } from './sections';
import { applySettingChange, usePendingSettings } from './setting-changes';
import { SettingsFileNotice } from './SettingsFileNotice';
import { useSettingsEditor } from './useSettingsEditor';

type SettingsDraftProps = {
  snapshot: SettingsSnapshot;
  session: Session;
  onReload: () => void;
  refreshing: boolean;
  children: ReactNode;
};

// Moving between sections keeps the draft, so only leaving Settings asks first. A theme being edited
// lives on its own page, so leaving that page asks too.
export const SettingsDraft: FC<SettingsDraftProps> = ({
  snapshot,
  session,
  onReload,
  refreshing,
  children,
}) => {
  const editor = useSettingsEditor(snapshot);
  const { value, dirty, changedElsewhere, saving, saved, error, change, cancel, submit } = editor;
  const pending = usePendingSettings();
  const [editingTheme, setEditingTheme] = useState(false);
  // A page that keeps its edit through moves within it, like opening another of its files.
  const [keptInPage, setKeptInPage] = useState(false);
  // Leaving drops a theme being edited along with its page.
  const stopTheme = () => setEditingTheme(false);
  const unsaved = dirty || editingTheme;

  const navigation = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      saving ||
      (editingTheme && !(keptInPage && next.pathname === current.pathname)) ||
      (dirty && !next.pathname.startsWith('/settings')),
    enableBeforeUnload: unsaved || saving,
    withResolver: true,
  });

  const props: SectionProps = {
    // What's saved now with the draft's edits over it, even while a clash keeps the draft on an
    // older revision, and the switches on their way over that.
    value: pending.reduce(applySettingChange, draftOver(value, editor.baseline, snapshot.settings)),
    onChange: change,
    disabled: saving,
    local: editor.local,
    onEditingChange: (editing, kept = false) => {
      setEditingTheme(editing);
      setKeptInPage(kept);
    },
    snapshot,
    session,
    unsaved,
  };

  return (
    <SettingsDraftContext value={{ props, submit }}>
      <LeaveDialog navigation={navigation} saving={saving} dirty={unsaved} onLeave={stopTheme} />
      <SettingsNotices
        restartRequired={snapshot.restartRequired}
        changedElsewhere={changedElsewhere}
        reloadDisabled={saving || refreshing}
        refreshing={refreshing}
        onReload={onReload}
      />
      {children}
      {(dirty || saving || saved || Boolean(error)) && (
        <SaveBar
          saving={saving}
          switching={editor.switching}
          dirty={dirty}
          unsaved={unsavedNames(editedSettings(value, editor.baseline), editor.local.dirty)}
          saved={saved}
          error={error}
          changedElsewhere={changedElsewhere}
          restartRequired={snapshot.restartRequired}
          onCancel={cancel}
          onSave={() => void submit()}
        />
      )}
    </SettingsDraftContext>
  );
};

type SettingsNoticesProps = {
  restartRequired: boolean;
  changedElsewhere: boolean;
  reloadDisabled: boolean;
  refreshing: boolean;
  onReload: () => void;
};

const SettingsNotices: FC<SettingsNoticesProps> = ({
  restartRequired,
  changedElsewhere,
  reloadDisabled,
  refreshing,
  onReload,
}) => {
  const restart = useDesktopRestart();

  return (
    <>
      <SettingsFileNotice />
      {restartRequired && (
        <div className="notice settings-notice" role="status">
          <span>
            Restart Visor's backend to apply some saved changes (network, browser or automatic Jira
            intake).
            {restart && ' Quitting the app leaves it running.'}
          </span>
          {restart && (
            <Button className="button button-quiet" onPress={() => restart()}>
              Restart backend
            </Button>
          )}
        </div>
      )}
      {changedElsewhere && (
        <div className="notice settings-notice" role="status">
          <span>Settings changed elsewhere. Your draft is kept.</span>
          <Button className="button button-quiet" onPress={onReload} isDisabled={reloadDisabled}>
            {refreshing ? 'Reloading...' : 'Reload saved settings'}
          </Button>
        </div>
      )}
    </>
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

const listed = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join('');

type SaveBarProps = {
  saving: boolean;
  switching: boolean;
  dirty: boolean;
  /** The fields with changes, by label, when every one has one; else the bar says just that. */
  unsaved: readonly string[];
  saved: boolean;
  error: string | false | null | undefined;
  changedElsewhere: boolean;
  restartRequired: boolean;
  onCancel: () => void;
  onSave: () => void;
};

// What the bar says now; a save that needs a restart says so, where the owner saved it.
const saveStatus = ({
  saving,
  dirty,
  unsaved,
  saved,
  restartRequired,
}: Pick<SaveBarProps, 'saving' | 'dirty' | 'unsaved' | 'saved' | 'restartRequired'>) => {
  if (saving) return 'Saving…';

  if (dirty)
    return unsaved.length && unsaved.length < 4 ? `Unsaved: ${listed(unsaved)}` : 'Unsaved changes';

  if (!saved) return undefined;

  return restartRequired
    ? "Saved. Restart Visor's backend to apply it."
    : 'Saved. No tasks were started or resumed.';
};

const SaveBar: FC<SaveBarProps> = (props) => {
  const {
    saving,
    switching,
    dirty,
    saved,
    error,
    changedElsewhere,
    restartRequired,
    onCancel,
    onSave,
  } = props;

  const restart = useDesktopRestart();

  return (
    <div className="settings-save" role="region" aria-label="Save settings" {...PINNED_BAR}>
      <span className="settings-save-status" role="status">
        {saveStatus(props)}
      </span>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <div className="settings-actions">
        {restart && saved && !dirty && !saving && restartRequired && (
          <Button className="button button-quiet" onPress={() => restart()}>
            Restart backend
          </Button>
        )}
        <Button
          className="button button-quiet"
          onPress={onCancel}
          isDisabled={saving || (!dirty && !changedElsewhere)}
        >
          Discard
        </Button>
        <Button
          className="button button-primary"
          onPress={onSave}
          isDisabled={saving || switching || !dirty || changedElsewhere}
        >
          {saving ? 'Saving...' : 'Save changes'}
        </Button>
      </div>
    </div>
  );
};

type LeaveDialogProps = {
  navigation: ReturnType<typeof useBlocker>;
  saving: boolean;
  dirty: boolean;
  onLeave: () => void;
};

const LEAVE_TEXT = {
  saving: 'Wait for the save to finish before leaving.',
  dirty: 'Your unsaved changes will be discarded.',
  clean: 'Your settings have been saved.',
};

const LeaveDialog: FC<LeaveDialogProps> = ({ navigation, saving, dirty, onLeave }) => {
  if (!('status' in navigation)) return null;

  let state: keyof typeof LEAVE_TEXT = 'clean';

  if (saving) state = 'saving';
  else if (dirty) state = 'dirty';

  const leaving = !navigation.next?.pathname.startsWith('/settings');

  return (
    <ModalOverlay
      className="settings-leave-overlay dialog-overlay"
      isOpen={navigation.status === 'blocked'}
      isDismissable
      onOpenChange={(open) => {
        if (!open && navigation.status === 'blocked') navigation.reset();
      }}
    >
      <Modal className="settings-leave-modal dialog-modal">
        <Dialog>
          <Heading slot="title">{leaving ? 'Leave Settings?' : 'Leave this page?'}</Heading>
          <p>{LEAVE_TEXT[state]}</p>
          <div className="settings-actions">
            <Button className="button button-quiet" autoFocus onPress={() => navigation.reset?.()}>
              Keep editing
            </Button>
            <Button
              className="button button-primary"
              isDisabled={saving}
              onPress={() => {
                onLeave();
                navigation.proceed?.();
              }}
            >
              {dirty && 'Discard and leave'}
              {!dirty && (leaving ? 'Leave Settings' : 'Leave')}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
