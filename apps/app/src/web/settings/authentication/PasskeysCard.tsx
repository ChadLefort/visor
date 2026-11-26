import type { PasskeySummary } from '@visor/shared/auth';
import { errorText } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Fingerprint, Pencil, Trash2 } from 'lucide-react';
import { type FC, useEffect, useState } from 'react';
import { Form, Label, TextField } from 'react-aria-components';

import {
  deletePasskey,
  listPasskeys,
  renamePasskey,
  startPasskeyRegistration,
  verifyPasskeyRegistration,
} from '@/web/auth/auth-client';

type PasskeysCardProps = {
  connected?: boolean;
  onChanged?: () => Promise<unknown> | void;
};

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

const formatDate = (timestamp: number | null) =>
  timestamp ? DATE_FORMAT.format(new Date(timestamp)) : null;

const registerPasskey = async (name?: string) => {
  const [{ createPasskey }, options] = await Promise.all([
    import('@/web/auth/webauthn'),
    startPasskeyRegistration(name),
  ]);

  const response = await createPasskey(options);

  return verifyPasskeyRegistration(response, name);
};

const deviceLabel = (deviceType: string) => {
  if (deviceType === 'multiDevice') return 'Multi-device';

  if (deviceType === 'singleDevice') return 'Single device';

  return deviceType;
};

type PasskeyRenameRowProps = {
  passkey: PasskeySummary;
  onSaved: (updated: PasskeySummary) => void;
  onCancel: () => void;
};

const PasskeyRenameRow: FC<PasskeyRenameRowProps> = ({ passkey, onSaved, onCancel }) => {
  const [draft, setDraft] = useState(passkey.name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const saveName = async () => {
    const trimmed = draft.trim();

    if (!trimmed || saving) return;

    setSaving(true);
    setError(null);

    try {
      const { passkey: updated } = await renamePasskey(passkey.id, trimmed);

      onSaved(updated);
    } catch (cause) {
      setError(cause);
    }

    setSaving(false);
  };

  return (
    <li className="settings-link passkey-row">
      <Form
        className="passkey-rename-form"
        onSubmit={(event) => {
          event.preventDefault();
          void saveName();
        }}
      >
        <TextField
          className="field"
          value={draft}
          onChange={setDraft}
          maxLength={80}
          isRequired
          autoFocus
          aria-label="Passkey name"
        >
          <Input noPasswordManager />
        </TextField>
        <div className="settings-actions">
          <Button
            className="button button-primary"
            type="submit"
            isDisabled={saving || !draft.trim()}
          >
            {saving ? 'Saving...' : 'Save'}
          </Button>
          <Button className="button button-quiet" onPress={onCancel} isDisabled={saving}>
            Cancel
          </Button>
        </div>
        {Boolean(error) && <ErrorNotice>{errorText(error)}</ErrorNotice>}
      </Form>
    </li>
  );
};

type PasskeyRowProps = {
  passkey: PasskeySummary;
  disabled: boolean;
  onRenamed: (updated: PasskeySummary) => void;
  onRequestDelete: (passkey: PasskeySummary) => void;
};

const PasskeyRow: FC<PasskeyRowProps> = ({ passkey, disabled, onRenamed, onRequestDelete }) => {
  const [editing, setEditing] = useState(false);
  const created = formatDate(passkey.createdAt);

  if (editing) {
    return (
      <PasskeyRenameRow
        passkey={passkey}
        onSaved={(updated) => {
          onRenamed(updated);
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }

  return (
    <li className="settings-link passkey-row">
      <div className="settings-link-row">
        <div className="settings-link-name">
          <div className="passkey-title">
            <strong>{passkey.name || 'Unnamed passkey'}</strong>
            {passkey.backedUp && <span className="badge badge-accent">Synced</span>}
          </div>
          <span>
            {deviceLabel(passkey.deviceType)}
            {created ? ` · Added ${created}` : ''}
          </span>
        </div>
        <div className="settings-actions">
          <Button
            className="button button-quiet"
            isDisabled={disabled}
            onPress={() => setEditing(true)}
          >
            <Pencil size={15} aria-hidden="true" />
            Rename
          </Button>
          <Button
            className="button button-quiet settings-link-remove"
            isDisabled={disabled}
            onPress={() => onRequestDelete(passkey)}
          >
            <Trash2 size={15} aria-hidden="true" />
            Remove
          </Button>
        </div>
      </div>
    </li>
  );
};

const usePasskeys = (connected: boolean, onChanged?: () => Promise<unknown> | void) => {
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [loading, setLoading] = useState(connected);
  const [nickname, setNickname] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [removing, setRemoving] = useState<PasskeySummary | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);

  useEffect(() => {
    if (!connected) return;

    let cancelled = false;

    void listPasskeys()
      .then((result) => {
        if (!cancelled) setPasskeys(result.passkeys);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [connected]);

  const addPasskey = async () => {
    if (!connected || adding) return;

    setAdding(true);
    setError(null);

    try {
      const { passkey } = await registerPasskey(nickname.trim() || undefined);

      setPasskeys((current) => [passkey, ...current]);
      setNickname('');
      await onChanged?.();
    } catch (cause) {
      setError(cause);
    }

    setAdding(false);
  };

  const confirmDelete = async () => {
    if (!removing || deletePending) return;

    setDeletePending(true);
    setDeleteError(null);

    try {
      await deletePasskey(removing.id);
      setPasskeys((current) => current.filter((item) => item.id !== removing.id));
      setRemoving(null);
      await onChanged?.();
    } catch (cause) {
      setDeleteError(cause);
    }

    setDeletePending(false);
  };

  return {
    passkeys,
    setPasskeys,
    loading,
    nickname,
    setNickname,
    adding,
    error,
    removing,
    setRemoving,
    deletePending,
    deleteError,
    setDeleteError,
    addPasskey,
    confirmDelete,
  };
};

type PasskeyAddFormProps = {
  nickname: string;
  disabled: boolean;
  adding: boolean;
  onNicknameChange: (value: string) => void;
  onAdd: () => void;
};

const PasskeyAddForm: FC<PasskeyAddFormProps> = ({
  nickname,
  disabled,
  adding,
  onNicknameChange,
  onAdd,
}) => (
  <Form
    className="passkey-add-form"
    onSubmit={(event) => {
      event.preventDefault();
      onAdd();
    }}
  >
    <TextField
      className="field"
      value={nickname}
      onChange={onNicknameChange}
      maxLength={80}
      isDisabled={disabled}
      data-setting-field
    >
      <Label>Passkey name (optional)</Label>
      <Input noPasswordManager placeholder="MacBook Touch ID" />
    </TextField>
    <Button className="button button-primary" type="submit" isDisabled={disabled}>
      <Fingerprint size={16} aria-hidden="true" />
      {adding ? 'Waiting for passkey...' : 'Add passkey'}
    </Button>
  </Form>
);

export const PasskeysCard: FC<PasskeysCardProps> = ({ connected = true, onChanged }) => {
  const state = usePasskeys(connected, onChanged);

  return (
    <fieldset className="settings-section authentication-group" data-setting-id="account.passkeys">
      <legend>Passkeys</legend>
      <p className="settings-section-description">
        Sign in with Touch ID, Face ID, Windows Hello, or a hardware security key.
      </p>
      {Boolean(state.error) && <ErrorNotice>{errorText(state.error)}</ErrorNotice>}
      {state.loading ? (
        <p className="settings-section-description">Loading passkeys...</p>
      ) : state.passkeys.length > 0 ? (
        <ul className="settings-links" aria-label="Registered passkeys">
          {state.passkeys.map((passkey) => (
            <PasskeyRow
              key={passkey.id}
              passkey={passkey}
              disabled={!connected || state.adding}
              onRenamed={(updated) =>
                state.setPasskeys((current) =>
                  current.map((item) => (item.id === updated.id ? updated : item)),
                )
              }
              onRequestDelete={(target) => {
                state.setDeleteError(null);
                state.setRemoving(target);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="settings-section-description">No passkeys registered yet.</p>
      )}
      <PasskeyAddForm
        nickname={state.nickname}
        disabled={!connected || state.adding}
        adding={state.adding}
        onNicknameChange={state.setNickname}
        onAdd={() => {
          void state.addPasskey();
        }}
      />
      <ConfirmDialog
        isOpen={state.removing !== null}
        onOpenChange={(open) => {
          if (!open) {
            state.setRemoving(null);
            state.setDeleteError(null);
          }
        }}
        title="Remove passkey"
        confirmLabel="Remove passkey"
        pendingLabel="Removing..."
        pending={state.deletePending}
        error={state.deleteError}
        onConfirm={() => {
          void state.confirmDelete();
        }}
      >
        <p>
          Remove <strong>{state.removing?.name || 'Unnamed passkey'}</strong>? You will no longer be
          able to sign in with it.
        </p>
      </ConfirmDialog>
    </fieldset>
  );
};
