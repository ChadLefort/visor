import { formatBytes } from '@visor/shared/bytes';
import type { Backup, BackupResult, BackupsView } from '@visor/shared/profile/backups';
import { BACKUP_KEEP } from '@visor/shared/profile/backups';
import { BACKUPS_DIRECTORY, REPLACED } from '@visor/shared/profile/profile-layout';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { displayTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { UnitNumberField } from '@visor/ui/forms/UnitNumberField';
import { toast } from '@visor/ui/toasts/toast';
import { Archive } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import { mutateWithRetry } from '~/web/shared/mutate-with-retry';

import {
  useAskRestart,
  useBackups,
  useDeleteBackup,
  useReconnect,
  useSetBackupSettings,
} from './backup-hooks';

const buildOf = (build: string | undefined) => build ?? 'an unknown build';

const MADE_LABEL: Record<Backup['made'], string> = {
  manual: 'Manual',
  update: 'Before update',
  upgrade: 'Before data upgrade · Kept until deleted',
};

const lastText = ({ action, at, outcome, message }: BackupResult) =>
  `The ${action} at ${displayTime(at)} ${outcome === 'skipped' ? 'was skipped' : 'failed'}. ${message}`;

const missedUpgradeText = ({ at, outcome, message }: BackupResult) =>
  `There is no backup from before the data upgrade at ${displayTime(at)}; the backup ${outcome === 'skipped' ? 'was skipped' : 'failed'}. ${message}`;

const sameResult = (a: BackupResult, b: BackupResult) =>
  a.action === b.action && a.outcome === b.outcome && a.at === b.at && a.message === b.message;

type Choice = { kind: 'backup' } | { kind: 'restore' | 'delete'; backup: Backup };

const BackupRow: FC<{ backup: Backup; busy: boolean; onChoose: (choice: Choice) => void }> = ({
  backup,
  busy,
  onChoose,
}) => {
  const when = displayTime(backup.at);

  return (
    <li className="settings-member">
      <Archive size={18} aria-hidden="true" />
      <span className="settings-member-name">
        <strong>{when}</strong>
        <span>
          {[
            `Made by ${buildOf(backup.build)}`,
            MADE_LABEL[backup.made],
            formatBytes(backup.size),
          ].join(' · ')}
        </span>
      </span>
      <div className="settings-member-actions">
        <Button
          className="button button-quiet"
          isDisabled={busy}
          onPress={() => onChoose({ kind: 'restore', backup })}
          aria-label={`Restore the backup from ${when}`}
        >
          Restore
        </Button>
        <Button
          className="button button-quiet"
          isDisabled={busy}
          onPress={() => onChoose({ kind: 'delete', backup })}
          aria-label={`Delete the backup from ${when}`}
        >
          Delete
        </Button>
      </div>
    </li>
  );
};

type ChoiceProps = {
  choice: Choice | undefined;
  view: BackupsView;
  ask: ReturnType<typeof useAskRestart>;
  onClose: () => void;
  onRestart: (restore?: string) => void;
};

const ChoiceDialog: FC<ChoiceProps> = ({ choice, view, ask, onClose, onRestart }) => {
  const remove = useDeleteBackup();

  const open = {
    isOpen: Boolean(choice),
    onOpenChange: (next: boolean) => {
      if (next) return;

      remove.reset();
      onClose();
    },
  };

  const asking = { pending: ask.isPending, error: ask.error, tone: 'primary' } as const;

  if (choice?.kind === 'delete') {
    return (
      <ConfirmDialog
        {...open}
        title={`Delete the backup from ${displayTime(choice.backup.at)}?`}
        confirmLabel="Delete backup"
        pendingLabel="Deleting…"
        pending={remove.isPending}
        error={remove.error}
        onConfirm={() =>
          remove.mutate(choice.backup.name, { onSuccess: () => open.onOpenChange(false) })
        }
      >
        <p>It can't be brought back.</p>
      </ConfirmDialog>
    );
  }

  if (choice?.kind === 'restore') {
    return (
      <ConfirmDialog
        {...open}
        title={`Restore the backup from ${displayTime(choice.backup.at)}?`}
        confirmLabel="Restore and restart"
        pendingLabel="Restoring…"
        {...asking}
        onConfirm={() => onRestart(choice.backup.name)}
      >
        <p>
          It was made by {buildOf(choice.backup.build)}, and Visor is running {buildOf(view.build)}{' '}
          now. Your sign-ins, linked instances and certificates go back to then too.
        </p>
        <p>
          Visor restarts to restore it, which stops replies that are running. What&apos;s there now
          is kept in ~/{BACKUPS_DIRECTORY}/{REPLACED}&lt;time&gt;.
        </p>
      </ConfirmDialog>
    );
  }

  return (
    <ConfirmDialog
      {...open}
      title="Back up now?"
      confirmLabel="Back up and restart"
      pendingLabel="Backing up…"
      {...asking}
      onConfirm={() => onRestart()}
    >
      <p>
        Visor restarts to make it, which stops replies that are running. It&apos;s back in a few
        seconds.
      </p>
    </ConfirmDialog>
  );
};

const AutomaticBackups: FC<{ view: BackupsView; busy: boolean }> = ({ view, busy }) => {
  const save = useSetBackupSettings();
  const settings = save.isPending && save.variables ? save.variables : view;

  const change = (next: Partial<typeof settings>) =>
    mutateWithRetry(
      save.mutate,
      { beforeUpdates: settings.beforeUpdates, keep: settings.keep, ...next },
      "Couldn't change automatic backups",
    );

  return (
    <>
      <SwitchField
        isSelected={settings.beforeUpdates}
        isDisabled={busy || save.isPending}
        onChange={(beforeUpdates) => change({ beforeUpdates })}
      >
        <SwitchButton className="switch" data-setting-field data-setting-id="backups.beforeUpdates">
          <span className="settings-switch-label" data-setting-label>
            <strong>Back up before each update</strong>
            <span>
              Visor backs up as it first starts a new build. Backups before a data upgrade still run
              when this is off and stay until you delete them.
            </span>
          </span>
          <span className="switch-track" aria-hidden="true" />
        </SwitchButton>
      </SwitchField>
      <UnitNumberField
        label="Keep"
        data-setting-id="backups.keep"
        value={settings.keep}
        onChange={(keep) => {
          if (Number.isInteger(keep) && keep !== settings.keep) change({ keep });
        }}
        isDisabled={busy || save.isPending || !settings.beforeUpdates}
        minValue={BACKUP_KEEP.min}
        maxValue={BACKUP_KEEP.max}
        step={1}
        unit={{ one: 'automatic backup', other: 'automatic backups' }}
        steppers
        data-setting-field
      />
    </>
  );
};

const Backups: FC<{ view: BackupsView }> = ({ view }) => {
  const [choice, setChoice] = useState<Choice>();
  const ask = useAskRestart();
  const reconnect = useReconnect();
  const busy = !view.error && (ask.isPending || reconnect.isPending || view.restarting);

  const close = () => {
    setChoice(undefined);
    ask.reset();
  };

  const onRestart = (restore?: string) =>
    ask.mutate(
      { bootId: view.bootId, ...(restore ? { restore } : {}) },
      {
        onSuccess: () => {
          close();
          reconnect.mutate(view.bootId, {
            onError: (error) => toast.error("Visor didn't come back", { error }),
          });
        },
      },
    );

  return (
    <>
      {view.error && <ErrorNotice>{view.error}</ErrorNotice>}
      {view.last &&
        view.last.outcome !== 'done' &&
        !busy &&
        !(view.missedUpgradeBackup && sameResult(view.last, view.missedUpgradeBackup)) && (
          <div className="notice notice-warning settings-notice" role="status">
            {lastText(view.last)}
          </div>
        )}
      <AutomaticBackups view={view} busy={busy} />
      <div className="settings-actions">
        <Button
          className="button"
          isDisabled={busy}
          onPress={() => setChoice({ kind: 'backup' })}
          data-setting-id="backups.now"
        >
          Back up now
        </Button>
      </div>
      {busy && (
        <p className="settings-section-description" role="status">
          Visor is restarting. This page reconnects when it&apos;s back.
        </p>
      )}
      {view.backups.length ? (
        <ul className="settings-members" data-vim-list data-setting-id="backups.list">
          {view.backups.map((backup) => (
            <BackupRow key={backup.name} backup={backup} busy={busy} onChoose={setChoice} />
          ))}
        </ul>
      ) : (
        <p className="settings-section-description" data-setting-id="backups.list">
          No backups yet.
        </p>
      )}
      <ChoiceDialog choice={choice} view={view} ask={ask} onClose={close} onRestart={onRestart} />
    </>
  );
};

export const BackupSettings: FC = () => {
  const backups = useBackups();

  return (
    <fieldset className="settings-section">
      <legend>Backups</legend>
      <p className="settings-section-description">
        A backup holds Visor&apos;s profile and your model sign-ins, models and Pi settings, in ~/
        {BACKUPS_DIRECTORY} on this computer.
      </p>
      {backups.error && (
        <ErrorNotice retry={() => void backups.refetch()}>{errorText(backups.error)}</ErrorNotice>
      )}
      {backups.data?.missedUpgradeBackup && (
        <div className="notice notice-warning settings-notice" role="status">
          {missedUpgradeText(backups.data.missedUpgradeBackup)}
        </div>
      )}
      {backups.data &&
        (backups.data.available ? (
          <Backups view={backups.data} />
        ) : (
          <p className="settings-section-description">
            Backups need the Visor app, or a backend started with bun run backend:start.
          </p>
        ))}
    </fieldset>
  );
};
