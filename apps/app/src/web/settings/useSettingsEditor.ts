import { useEditorPreferences } from '@visor/editor/open-in/preferences';
import type { SettingsSnapshot, SettingsValues } from '@visor/shared/settings/settings';
import { toast } from '@visor/ui/toasts/toast';
import { useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';

import { settingsConflict, settingsProblem } from './data';
import { prepareSettings, rebaseSettings } from './draft';
import { useSharingDraft } from './instances/sharing-draft';
import { usePendingSettings } from './setting-changes';
import { useSaveSettings } from './useSettings';

// Said only while a clash keeps the draft from moving onto what's saved; a draft that could move
// onto it has, and saves again.
const CONFLICT_TEXT =
  "Another save changed a setting you changed too, so Visor can't save over it. Your changes stay on this page until you leave Settings, and Discard loads the saved settings.";

const useSaving = () => {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const [conflict, setConflict] = useState(false);
  const busy = useRef(false);

  const setProblem = (problem: string | undefined) => {
    setError(problem);
    setConflict(false);
  };

  const reset = () => {
    setSaved(false);
    setProblem(undefined);
  };

  const persist = async (action: () => Promise<void>) => {
    busy.current = true;
    setSaving(true);
    reset();

    try {
      await action();
      setSaved(true);
    } catch (error) {
      // A clash stays on the page until it's sorted out; anything else is a save that failed.
      if (settingsConflict(error)) setConflict(true);
      else toast.error("Couldn't save your settings", { error });
    }

    busy.current = false;
    setSaving(false);
  };

  return {
    saving,
    saved,
    error,
    conflict,
    setError: setProblem,
    reset,
    isBusy: () => busy.current,
    persist,
  };
};

const useSettingsDraft = (snapshot: SettingsSnapshot, feedback: ReturnType<typeof useSaving>) => {
  const [editor, setEditor] = useState({ baseline: snapshot, value: snapshot.settings });
  const local = useEditorPreferences();
  const sharing = useSharingDraft();
  const save = useSaveSettings();
  const settingsDirty = JSON.stringify(editor.value) !== JSON.stringify(editor.baseline.settings);

  // A draft follows what's saved, like a switch that saved at once or a Jira board opened on
  // another device, keeping its own edits; only a save that changed one of them too stops it.
  if (!save.isPending && snapshot.revision !== editor.baseline.revision) {
    const value = settingsDirty
      ? rebaseSettings(editor.value, editor.baseline.settings, snapshot.settings)
      : snapshot.settings;

    if (value) setEditor({ baseline: snapshot, value });
  }

  const edit = (action: () => void) => {
    if (feedback.isBusy()) return;

    feedback.reset();
    save.reset();
    action();
  };

  const persist = async () => {
    // Call native persistence before any await so Save keeps its user activation.
    const others = settingsDirty || local.dirty;

    await local.persist();

    if (settingsDirty) {
      const result = await save.mutateAsync({
        revision: editor.baseline.revision,
        settings: prepareSettings(editor.value),
      });

      setEditor({ baseline: result, value: result.settings });
    }

    try {
      await sharing.persist();
    } catch (error) {
      if (!others) throw error;

      toast.error("Saved your other changes, but couldn't change sharing", { error });
    }
  };

  return {
    value: editor.value,
    baseline: editor.baseline.settings,
    dirty: settingsDirty || local.dirty || sharing.dirty,
    changedElsewhere: snapshot.revision !== editor.baseline.revision,
    local: {
      ...local,
      change: (value: Parameters<typeof local.change>[0]) => edit(() => local.change(value)),
    },
    sharing: {
      ...sharing,
      change: (...args: Parameters<typeof sharing.change>) => edit(() => sharing.change(...args)),
    },
    change: (patch: Partial<SettingsValues>) =>
      edit(() =>
        setEditor((previous) => ({ ...previous, value: { ...previous.value, ...patch } })),
      ),
    cancel: () =>
      edit(() => {
        local.cancel();
        sharing.cancel();
        setEditor({ baseline: snapshot, value: snapshot.settings });
      }),
    persist,
  };
};

export const useSettingsEditor = (snapshot: SettingsSnapshot) => {
  const feedback = useSaving();
  const draft = useSettingsDraft(snapshot, feedback);
  // A switch saving now moves the revision the draft saves against, so Save waits for it.
  const switching = usePendingSettings().length > 0;

  const submit = async (event?: SyntheticEvent) => {
    event?.preventDefault();

    if (feedback.isBusy() || switching || !draft.dirty || draft.changedElsewhere) return;

    const problem =
      settingsProblem(prepareSettings(draft.value)) ??
      draft.local.validate() ??
      draft.sharing.validate();

    feedback.setError(problem);

    if (problem) return;

    await feedback.persist(draft.persist);
  };

  return {
    ...draft,
    saving: feedback.saving,
    switching,
    saved: feedback.saved,
    error: feedback.conflict ? draft.changedElsewhere && CONFLICT_TEXT : feedback.error,
    submit,
  };
};
