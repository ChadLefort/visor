import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  isPasskeyOriginSupported,
  PASSKEY_NAME_MAX_LENGTH,
  PasskeyRenameSchema,
} from '@visor/shared/auth/auth';
import type { PasskeySummary } from '@visor/shared/auth/auth';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import { PasswordField } from '@visor/ui/forms/PasswordField';
import { Fingerprint, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Form, Label, Link, TextField } from 'react-aria-components';

import {
  browserOrigin,
  deletePasskey,
  listPasskeys,
  renamePasskey,
  startPasskeyRegistration,
  verifyPasskeyRegistration,
} from '~/web/auth/auth-client';
import { OwnerUsername } from '~/web/auth/OwnerUsername';

import { AUTHENTICATION_KEY } from './authentication';

const PASSKEYS_KEY = [...AUTHENTICATION_KEY, 'passkeys'] as const;

type PasskeysCardProps = {
  passwordConfigured: boolean;
  passkeyOrigins?: string[];
  connected?: boolean;
  onChanged?: () => Promise<unknown> | void;
};

const passkeyAvailability = (passkeyOrigins?: string[]) => {
  if (passkeyOrigins === undefined) return { canRegister: true } as const;

  const [firstOrigin] = passkeyOrigins;

  if (firstOrigin === undefined) return { canRegister: false, reason: 'ip' } as const;

  const origin = browserOrigin();

  if (origin && !isPasskeyOriginSupported(origin)) {
    return { canRegister: false, reason: 'elsewhere', origin: firstOrigin } as const;
  }

  if (origin && !passkeyOrigins.includes(origin)) {
    return { canRegister: false, reason: 'unconfigured', origin } as const;
  }

  return { canRegister: true } as const;
};

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

const formatDate = (timestamp: number | null) =>
  timestamp ? DATE_FORMAT.format(new Date(timestamp)) : null;

type NewPasskey = { password: string; name?: string };

const registerPasskey = async ({ password, name }: NewPasskey) => {
  const [{ startRegistration }, options] = await Promise.all([
    import('@simplewebauthn/browser'),
    startPasskeyRegistration(password, name),
  ]);

  const response = await startRegistration({ optionsJSON: options });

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
  const save = useMutation({
    mutationFn: (name: string) => renamePasskey(passkey.id, name),
    onSuccess: ({ passkey: updated }) => onSaved(updated),
  });

  const form = useForm({
    ...draftForm({ name: passkey.name ?? '' }, ({ name }) =>
      PasskeyRenameSchema.safeParse({ name }).success ? undefined : 'Enter a passkey name.',
    ),
    onSubmit: async ({ value }) => {
      await save.mutateAsync(value.name.trim());
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return (
    <li className="settings-link passkey-row">
      <Form className="passkey-rename-form" onSubmit={onDraftSubmit(form)}>
        <form.Field name="name">
          {(field) => (
            <TextField
              className="field"
              value={field.state.value}
              onChange={field.handleChange}
              maxLength={PASSKEY_NAME_MAX_LENGTH}
              isRequired
              autoFocus
              aria-label="Passkey name"
            >
              <Input noPasswordManager />
            </TextField>
          )}
        </form.Field>
        <div className="settings-actions">
          <Button
            className="button button-primary"
            type="submit"
            isDisabled={!canSubmit || save.isPending}
          >
            {save.isPending ? 'Saving...' : 'Save'}
          </Button>
          <Button className="button button-quiet" onPress={onCancel} isDisabled={save.isPending}>
            Cancel
          </Button>
        </div>
        {Boolean(save.error) && <ErrorNotice>{errorText(save.error)}</ErrorNotice>}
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

type PasskeyAddFormProps = {
  disabled: boolean;
  pending: boolean;
  onAdd: (passkey: NewPasskey) => Promise<unknown>;
};

const PasskeyAddForm: FC<PasskeyAddFormProps> = ({ disabled, pending, onAdd }) => {
  const form = useForm({
    ...draftForm({ name: '', password: '' }, ({ password }) =>
      password ? undefined : 'Enter your current password.',
    ),
    onSubmit: async ({ value, formApi }) => {
      if (disabled) return;

      const name = value.name.trim();

      await onAdd({ password: value.password, ...(name ? { name } : {}) });
      resetDraft(formApi);
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return (
    <Form className="passkey-add-form" onSubmit={onDraftSubmit(form)}>
      <form.Field name="name">
        {(field) => (
          <TextField
            className="field"
            value={field.state.value}
            onChange={field.handleChange}
            maxLength={PASSKEY_NAME_MAX_LENGTH}
            isDisabled={disabled}
          >
            <Label>Passkey name (optional)</Label>
            <Input noPasswordManager placeholder="MacBook Touch ID" />
          </TextField>
        )}
      </form.Field>
      <OwnerUsername />
      <form.Field name="password">
        {(field) => (
          <PasswordField
            label="Current password"
            description="A new way to sign in needs your password, not just this session."
            autoComplete="current-password"
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={disabled}
            isRequired
          />
        )}
      </form.Field>
      <Button className="button button-primary" type="submit" isDisabled={disabled || !canSubmit}>
        <Fingerprint size={16} aria-hidden="true" />
        {pending ? 'Waiting for passkey...' : 'Add passkey'}
      </Button>
    </Form>
  );
};

const usePasskeys = (connected: boolean, onChanged?: () => Promise<unknown> | void) => {
  const client = useQueryClient();
  const [removing, setRemoving] = useState<PasskeySummary | null>(null);

  const query = useQuery({
    queryKey: PASSKEYS_KEY,
    queryFn: async () => (await listPasskeys()).passkeys,
    enabled: connected,
    retry: false,
  });

  const add = useMutation({
    mutationFn: registerPasskey,
    onSuccess: async ({ passkey }) => {
      client.setQueryData<PasskeySummary[]>(PASSKEYS_KEY, (current) => [
        passkey,
        ...(current ?? []),
      ]);
      await client.invalidateQueries({ queryKey: PASSKEYS_KEY });
      await onChanged?.();
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => deletePasskey(id),
    onSuccess: async (_, id) => {
      client.setQueryData<PasskeySummary[]>(PASSKEYS_KEY, (current) =>
        (current ?? []).filter((item) => item.id !== id),
      );
      setRemoving(null);
      await client.invalidateQueries({ queryKey: PASSKEYS_KEY });
      await onChanged?.();
    },
  });

  const updateRenamed = (updated: PasskeySummary) => {
    client.setQueryData<PasskeySummary[]>(PASSKEYS_KEY, (current) =>
      (current ?? []).map((item) => (item.id === updated.id ? updated : item)),
    );
    void client.invalidateQueries({ queryKey: PASSKEYS_KEY });
  };

  return {
    passkeys: query.data ?? [],
    loading: connected && query.isPending,
    error: add.error ?? query.error,
    add,
    remove,
    removing,
    setRemoving,
    updateRenamed,
  };
};

type PasskeyListProps = {
  loading: boolean;
  passkeys: readonly PasskeySummary[];
  canRegister: boolean;
  disabled: boolean;
  onRenamed: (updated: PasskeySummary) => void;
  onRequestDelete: (passkey: PasskeySummary) => void;
};

const PasskeyList: FC<PasskeyListProps> = ({
  loading,
  passkeys,
  canRegister,
  disabled,
  onRenamed,
  onRequestDelete,
}) => {
  if (loading) return <p className="settings-section-description">Loading passkeys...</p>;

  if (passkeys.length > 0) {
    return (
      <ul className="settings-links" aria-label="Registered passkeys">
        {passkeys.map((passkey) => (
          <PasskeyRow
            key={passkey.id}
            passkey={passkey}
            disabled={disabled}
            onRenamed={onRenamed}
            onRequestDelete={onRequestDelete}
          />
        ))}
      </ul>
    );
  }

  return canRegister ? (
    <p className="settings-section-description">No passkeys registered yet.</p>
  ) : null;
};

type PasskeyUnavailableNoticeProps = {
  availability: Extract<ReturnType<typeof passkeyAvailability>, { canRegister: false }>;
};

const PasskeyUnavailableNotice: FC<PasskeyUnavailableNoticeProps> = ({ availability }) => {
  if (availability.reason === 'elsewhere') {
    return (
      <p className="settings-section-description" role="status">
        Passkeys work where Visor is opened by name. Add one at{' '}
        <Link href={`${availability.origin}/settings/account`} target="_blank" rel="noreferrer">
          {new URL(availability.origin).host}
        </Link>
        .
      </p>
    );
  }

  if (availability.reason === 'unconfigured') {
    return (
      <p className="settings-section-description" role="status">
        To use passkeys at <code>{availability.origin}</code>, set it under{' '}
        <strong>Settings → Instances</strong> (Use my own address instead) or{' '}
        <code>PUBLIC_ORIGIN</code>.
      </p>
    );
  }

  return (
    <p className="settings-section-description" role="status">
      Passkeys require opening Visor on <code>localhost</code> or a hostname, not an IP address like{' '}
      <code>127.0.0.1</code>.
    </p>
  );
};

type RemovePasskeyDialogProps = {
  target: PasskeySummary | null;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (id: string) => void;
};

const RemovePasskeyDialog: FC<RemovePasskeyDialogProps> = ({
  target,
  pending,
  error,
  onClose,
  onConfirm,
}) => (
  <ConfirmDialog
    isOpen={target !== null}
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
    title="Remove passkey"
    confirmLabel="Remove passkey"
    pendingLabel="Removing..."
    pending={pending}
    error={error}
    onConfirm={() => {
      if (target) onConfirm(target.id);
    }}
  >
    <p>
      Remove <strong>{target?.name || 'Unnamed passkey'}</strong>? You will no longer be able to
      sign in with it.
    </p>
  </ConfirmDialog>
);

type PasskeyAddingProps = {
  passwordConfigured: boolean;
  availability: ReturnType<typeof passkeyAvailability>;
  disabled: boolean;
  pending: boolean;
  onAdd: (passkey: NewPasskey) => Promise<unknown>;
};

const PasskeyAdding: FC<PasskeyAddingProps> = ({
  passwordConfigured,
  availability,
  disabled,
  pending,
  onAdd,
}) => {
  if (!availability.canRegister) return <PasskeyUnavailableNotice availability={availability} />;

  if (!passwordConfigured) {
    return <p className="settings-section-description">Set a password first to add a passkey.</p>;
  }

  return <PasskeyAddForm disabled={disabled} pending={pending} onAdd={onAdd} />;
};

export const PasskeysCard: FC<PasskeysCardProps> = ({
  passwordConfigured,
  passkeyOrigins,
  connected = true,
  onChanged,
}) => {
  const state = usePasskeys(connected, onChanged);
  const availability = passkeyAvailability(passkeyOrigins);
  const disabled = !connected || state.add.isPending;

  return (
    <section
      className="settings-subsection auth-security-subsection"
      data-setting-id="account.passkeys"
    >
      <h3>Passkeys</h3>
      <p className="settings-section-description">
        Sign in with Touch ID, Face ID, Windows Hello, or a hardware security key.
      </p>
      {Boolean(state.error) && <ErrorNotice>{errorText(state.error)}</ErrorNotice>}
      <PasskeyList
        loading={state.loading}
        passkeys={state.passkeys}
        canRegister={availability.canRegister}
        disabled={disabled}
        onRenamed={state.updateRenamed}
        onRequestDelete={(target) => {
          state.remove.reset();
          state.setRemoving(target);
        }}
      />
      <PasskeyAdding
        passwordConfigured={passwordConfigured}
        availability={availability}
        disabled={disabled}
        pending={state.add.isPending}
        onAdd={(passkey) => state.add.mutateAsync(passkey)}
      />
      <RemovePasskeyDialog
        target={state.removing}
        pending={state.remove.isPending}
        error={state.remove.error}
        onClose={() => {
          state.setRemoving(null);
          state.remove.reset();
        }}
        onConfirm={(id) => state.remove.mutate(id)}
      />
    </section>
  );
};
