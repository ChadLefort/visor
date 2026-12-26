import { useBlocker } from '@tanstack/react-router';
import type { Session } from '@visor/shared/auth/auth';
import type { SettingId, SettingsSnapshot } from '@visor/shared/settings/settings';
import { Modal } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button, Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { useBackendOutlivesApp, useDesktopBridge } from '~/web/shared/desktop-bridge';
import { PINNED_BAR } from '~/web/shared/layout/pinned-bar';

import { draftOver, editedSettings } from './draft';
import { SettingsDraftContext } from './draft-context';
import { SECTIONS } from './sections';
import type { SectionProps } from './sections';
import { applySettingChange, usePendingSettings } from './setting-changes';
import { SettingsFileNotice } from './SettingsFileNotice';
import { useSettingsEditor } from './useSettingsEditor';

type LeaveGuard = { saving: boolean; dirty: boolean; editingTheme: boolean; keptInPage: boolean };

const useLeaveBlocker = ({ saving, dirty, editingTheme, keptInPage }: LeaveGuard) =>
  useBlocker({
    shouldBlockFn: ({ current, next }) =>
      saving ||
      (editingTheme && !(keptInPage && next.pathname === current.pathname)) ||
      (dirty && !next.pathname.startsWith('/settings')),
    enableBeforeUnload: dirty || editingTheme || saving,
    withResolver: true,
  });

type SettingsDraftProps = {
  snapshot: SettingsSnapshot;
  session: Session;
  onReload: () => void;
  refreshing: boolean;
  children: ReactNode;
};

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
  const [keptInPage, setKeptInPage] = useState(false);
  const stopTheme = () => setEditingTheme(false);
  const unsaved = dirty || editingTheme;

  const navigation = useLeaveBlocker({ saving, dirty, editingTheme, keptInPage });

  const props: SectionProps = {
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
    <SettingsDraftContext value={{ props, submit, sharing: editor.sharing }}>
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
          unsaved={unsavedNames(
            editedSettings(value, editor.baseline),
            editor.local.dirty,
            editor.sharing.settingIds,
          )}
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
  const restart = useDesktopBridge()?.restartBackend;
  const outlivesApp = useBackendOutlivesApp();

  return (
    <>
      <SettingsFileNotice />
      {restartRequired && (
        <div className="notice settings-notice" role="status">
          <span>
            Restart Visor's backend to apply some saved changes (network, browser or automatic Jira
            intake).
            {outlivesApp && ' Quitting the app leaves it running.'}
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

const LABELS = new Map<string, string>([
  ...SECTIONS.flatMap(({ settings }) => settings.map(({ id, label }) => [id, label] as const)),
  ['jiraBoard', 'Jira workflow'],
  ['sidebarOrder', 'Rail order'],
  ['calendarStyles', 'Calendar colors and icons'],
  ['managedPortRange', 'Ports'],
  ['instances', 'Other instances'],
  ['instanceColor', 'Badge'],
  ['instanceIcon', 'Badge'],
  ['instances.ownAddress', 'Own address'],
]);

const unsavedNames = (
  edited: readonly SettingId[],
  editor: boolean,
  sharing: readonly string[],
) => {
  const names = [...edited, ...sharing].map((id) => LABELS.get(id));

  if (editor) names.push(LABELS.get('editor.preferred'));

  return names.every((name) => name !== undefined) ? [...new Set(names)] : [];
};

const listed = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join('');

type SaveBarProps = {
  saving: boolean;
  switching: boolean;
  dirty: boolean;
  unsaved: readonly string[];
  saved: boolean;
  error: string | false | null | undefined;
  changedElsewhere: boolean;
  restartRequired: boolean;
  onCancel: () => void;
  onSave: () => void;
};

const saveStatus = ({
  saving,
  dirty,
  unsaved,
  saved,
  restartRequired,
}: Pick<SaveBarProps, 'saving' | 'dirty' | 'unsaved' | 'saved' | 'restartRequired'>) => {
  if (saving) return 'Saving…';

  if (dirty) {
    return unsaved.length && unsaved.length < 4 ? `Unsaved: ${listed(unsaved)}` : 'Unsaved changes';
  }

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

  const restart = useDesktopBridge()?.restartBackend;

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
  navigation: ReturnType<typeof useLeaveBlocker>;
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
