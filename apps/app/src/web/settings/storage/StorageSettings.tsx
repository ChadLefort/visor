import { formatBytes } from '@visor/shared/bytes';
import { pickedItems } from '@visor/shared/chats/bulk-actions';
import type { StorageChat, StoragePart, StorageView } from '@visor/shared/profile/storage';
import { CHAT_RETENTION_DAYS } from '@visor/shared/settings/settings';
import { displayTime } from '@visor/shared/time/display-time';
import { errorText } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { UnitNumberField } from '@visor/ui/forms/UnitNumberField';
import { useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { RemoveSelected } from '~/web/conversation-actions/RemoveSelected';
import { useDashboard } from '~/web/data/dashboard';

import type { SettingsGroupProps } from '../draft';
import type { SectionProps } from '../sections';
import { InlineBone } from '../SettingsBones';
import { useEmptyPart, useStorage } from './storage-hooks';
import './assets/storage.css';

const share = (part: StoragePart, used: number) => `${Math.round((part.bytes / used) * 100)}%`;

const StorageBar: FC<{ view: StorageView }> = ({ view: { parts, used } }) => {
  const shown = parts.filter(({ bytes }) => bytes > 0);

  return (
    <div
      className="storage-bar"
      role="img"
      aria-label={shown
        .map((part) => `${part.name}, ${formatBytes(part.bytes)}, ${share(part, used)}`)
        .join('; ')}
    >
      {shown.map((part) => (
        <span
          key={part.id}
          className="storage-part"
          data-part={part.id}
          style={{ flexGrow: part.bytes }}
        />
      ))}
    </div>
  );
};

type EmptyPartProps = {
  part: StoragePart;
  onClose: () => void;
  onKept: (kept: string[]) => void;
};

const EmptyPart: FC<EmptyPartProps> = ({ part: { id, remove, bytes }, onClose, onKept }) => {
  const empty = useEmptyPart();

  if (!remove || (id !== 'archived' && id !== 'screenshots')) return null;

  return (
    <ConfirmDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={remove.title}
      confirmLabel={remove.label}
      pendingLabel="Removing…"
      action={empty}
      onConfirm={() =>
        empty.mutate(
          { part: id, keys: remove.keys },
          {
            onSuccess: ({ kept }) => {
              onKept(kept);
              onClose();
            },
          },
        )
      }
    >
      <p>
        It frees {formatBytes(bytes)}. {remove.body}
      </p>
    </ConfirmDialog>
  );
};

const DatabaseCard: FC<{ view: StorageView }> = ({ view }) => {
  const [asking, setAsking] = useState<StoragePart>();
  const [kept, setKept] = useState<string[]>([]);

  return (
    <fieldset className="settings-section" data-setting-id="storage.database">
      <legend>Database</legend>
      <p className="storage-total">
        <strong>{formatBytes(view.used)}</strong>
        <span>{formatBytes(view.diskFree)} free on this disk</span>
      </p>
      <div className="storage-stack">
        <StorageBar view={view} />
        <ul className="settings-members">
          {view.parts.map((part) => (
            <li key={part.id} className="settings-member">
              <span className="storage-part storage-dot" data-part={part.id} aria-hidden="true" />
              <span className="settings-member-name">
                <strong>{part.name}</strong>
                <span>{part.about}</span>
              </span>
              <div className="settings-member-actions">
                {part.remove && part.bytes > 0 && (
                  <Button className="button button-quiet" onPress={() => setAsking(part)}>
                    {part.remove.label}
                  </Button>
                )}
                <span className="storage-size">{formatBytes(part.bytes)}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
      {view.spare > 0 && (
        <p className="settings-section-description">
          The file also holds {formatBytes(view.spare)} of empty space. New messages fill it, and
          Visor can give it back to the disk when it starts.
        </p>
      )}
      {kept.length > 0 && (
        <div className="notice notice-warning settings-notice" role="status">
          {kept.join(' ')}
        </div>
      )}
      {asking && <EmptyPart part={asking} onClose={() => setAsking(undefined)} onKept={setKept} />}
    </fieldset>
  );
};

const chatDetail = ({ updatedAt, screenshots }: StorageChat) =>
  [
    `Last used ${displayTime(updatedAt)}`,
    ...(screenshots ? [`${formatBytes(screenshots)} of screenshots`] : []),
  ].join(' · ');

const LargestChats: FC<{ chats: StorageChat[]; onRemoved: () => void }> = ({
  chats,
  onRemoved,
}) => {
  const [removing, setRemoving] = useState<string>();
  const { data: dashboard } = useDashboard();
  const picked = removing ? pickedItems(dashboard, [removing]) : [];

  const close = () => {
    setRemoving(undefined);
    onRemoved();
  };

  return (
    <>
      <ul className="settings-members" data-vim-list data-setting-id="storage.largest">
        {chats.map((chat) => (
          <li key={chat.key} className="settings-member storage-chat">
            <span className="settings-member-name">
              <strong>{chat.title}</strong>
              <span>{chatDetail(chat)}</span>
            </span>
            <div className="settings-member-actions">
              <Button
                className="button button-quiet"
                aria-label={`Remove ${chat.title}`}
                onPress={() => setRemoving(chat.key)}
              >
                Remove
              </Button>
              <span className="storage-size">{formatBytes(chat.bytes)}</span>
            </div>
          </li>
        ))}
      </ul>
      {picked.length > 0 && <RemoveSelected items={picked} onClose={close} />}
    </>
  );
};

const KeepScreenshots: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <UnitNumberField
    className="settings-narrow"
    label="Keep screenshots"
    unit={{ one: 'day', other: 'days' }}
    description="Older ones leave every chat, pinned and archived too. The words stay. 0 keeps them."
    name="screenshotRetentionDays"
    data-setting-id="screenshotRetentionDays"
    value={value.screenshotRetentionDays}
    onChange={(days) => {
      if (!Number.isNaN(days)) onChange({ screenshotRetentionDays: days });
    }}
    isRequired
    isDisabled={disabled}
    minValue={CHAT_RETENTION_DAYS.min}
    maxValue={CHAT_RETENTION_DAYS.max}
    step={1}
    formatOptions={{ useGrouping: false }}
    steppers
  />
);

const OtherFiles: FC<{ files: StorageView['files'] }> = ({ files }) => (
  <fieldset className="settings-section" data-setting-id="storage.files">
    <legend>Other files</legend>
    <ul className="settings-members">
      {files.map(({ id, name, about, bytes }) => (
        <li key={id} className="settings-member storage-chat">
          <span className="settings-member-name">
            <strong>{name}</strong>
            <span>{about}</span>
          </span>
          <span className="storage-size">{formatBytes(bytes)}</span>
        </li>
      ))}
    </ul>
  </fieldset>
);

const DatabaseBones: FC = () => (
  <fieldset className="settings-section" aria-busy="true">
    <legend>Database</legend>
    <p className="storage-total">
      <strong>
        <InlineBone chars={6} />
      </strong>
    </p>
    <div className="storage-bar storage-bar-waiting" />
  </fieldset>
);

export const StorageSettings: FC<SectionProps> = ({ value, onChange, disabled }) => {
  const storage = useStorage();
  const view = storage.data;

  return (
    <>
      {storage.error && (
        <ErrorNotice retry={() => void storage.refetch()}>{errorText(storage.error)}</ErrorNotice>
      )}
      {view ? <DatabaseCard view={view} /> : storage.isPending && <DatabaseBones />}
      <fieldset className="settings-section">
        <legend>Chats</legend>
        <div className="storage-stack">
          <KeepScreenshots value={value} onChange={onChange} disabled={disabled} />
          {view && view.largest.length > 0 && (
            <LargestChats chats={view.largest} onRemoved={() => void storage.refetch()} />
          )}
        </div>
      </fieldset>
      {view && view.files.length > 0 && <OtherFiles files={view.files} />}
    </>
  );
};
