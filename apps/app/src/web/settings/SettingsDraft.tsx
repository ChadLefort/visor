import { useBlocker } from '@tanstack/react-router';
import type { Session } from '@visor/shared/auth';
import type { SettingsSnapshot } from '@visor/shared/settings';
import type { FC, ReactNode } from 'react';

import { draftOver, editedSettings } from './draft';
import { PageHoldContext, SettingsDraftContext, usePageHolds } from './draft-context';
import { LeaveDialog } from './LeaveDialog';
import { SettingsSaveBar } from './SaveBar';
import type { SectionProps } from './sections';
import { applySettingChange, usePendingSettings } from './setting-changes';
import { SettingsNotices } from './SettingsNotices';
import { useSettingsEditor } from './useSettingsEditor';

type SettingsDraftProps = {
  snapshot: SettingsSnapshot;
  session: Session;
  onReload: () => void;
  refreshing: boolean;
  children: ReactNode;
};

// Moving between sections keeps the draft, so only leaving Settings asks first. An edit outside the
// draft, like a theme being edited, lives on its own page, so leaving that page asks too.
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
  const holds = usePageHolds();
  const unsaved = dirty || holds.held;

  const navigation = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      saving ||
      (holds.held && !(holds.keptInPage && next.pathname === current.pathname)) ||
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
    snapshot,
    session,
    dirty,
  };

  return (
    <SettingsDraftContext value={{ props, submit }}>
      <PageHoldContext value={holds.hold}>
        <LeaveDialog
          navigation={navigation}
          saving={saving}
          dirty={unsaved}
          onLeave={holds.clear}
        />
        <SettingsNotices
          restartRequired={snapshot.restartRequired}
          changedElsewhere={changedElsewhere}
          reloadDisabled={saving || refreshing}
          refreshing={refreshing}
          onReload={onReload}
        />
        {children}
        {(dirty || saving || saved || Boolean(error)) && (
          <SettingsSaveBar
            saving={saving}
            switching={editor.switching}
            dirty={dirty}
            edited={editedSettings(value, editor.baseline)}
            editorEdited={editor.local.dirty}
            saved={saved}
            error={error}
            changedElsewhere={changedElsewhere}
            restartRequired={snapshot.restartRequired}
            onCancel={cancel}
            onSave={() => void submit()}
          />
        )}
      </PageHoldContext>
    </SettingsDraftContext>
  );
};
