import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation } from '@tanstack/react-query';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { OIDC_CALLBACK_PATH } from '@visor/shared/auth/auth';
import {
  EMPTY_OIDC_STATUS,
  OIDC_FIELD_LIMITS,
  OIDC_PRESETS,
  OidcConfigInputSchema,
  oidcPreset,
} from '@visor/shared/auth/oidc';
import type { OidcPresetId, OidcStatus } from '@visor/shared/auth/oidc';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { draftForm, onDraftSubmit } from '@visor/ui/forms/form';
import { PasswordField } from '@visor/ui/forms/PasswordField';
import { Check, ChevronDown, ExternalLink, Link2Off, Trash2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  CheckboxButton,
  CheckboxField,
  FieldError,
  Form,
  Label,
  Link,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  SwitchButton,
  SwitchField,
  Text,
  TextField,
} from 'react-aria-components';

import {
  browserOrigin,
  deleteOidcConfig,
  saveOidcConfig,
  startOidcLink,
  unlinkOidc,
} from '~/web/auth/auth-client';
import { OwnerUsername } from '~/web/auth/OwnerUsername';
import { CopyCode } from '~/web/shared/CopyCode';

import type { OidcReturnState } from '../routes';
import '@visor/ui/controls/assets/checkbox.css';

const OidcPresetIcon = lazy(() =>
  import('~/web/auth/oidc-presets').then((module) => ({ default: module.OidcPresetIcon })),
);

type OidcSettingsCardProps = {
  passwordConfigured: boolean;
  oidc?: OidcStatus;
  /** The address the identity provider returns to; linking must start there to keep its cookies. */
  publicOrigin?: string;
  oidcReturn?: OidcReturnState;
  onClearOidcReturn?: () => void;
  connected?: boolean;
  onChanged?: () => Promise<unknown> | void;
};

type OidcDraft = {
  preset: OidcPresetId;
  displayName: string;
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  clearClientSecret: boolean;
  scopes: string;
  enabled: boolean;
  password: string;
};

type OidcNotice = { error: boolean; text: string };

const draftFromStatus = (status: OidcStatus): OidcDraft => ({
  preset: status.preset,
  displayName: status.displayName,
  issuerUrl: status.issuerUrl,
  clientId: status.clientId,
  clientSecret: '',
  clearClientSecret: false,
  scopes: status.scopes.join(' '),
  enabled: status.enabled,
  password: '',
});

const statusKey = (status: OidcStatus) =>
  [
    status.configured,
    status.enabled,
    status.linked,
    status.preset,
    status.displayName,
    status.issuerUrl,
    status.clientId,
    status.hasClientSecret,
    status.scopes.join(' '),
  ].join('|');

const parseScopes = (value: string) =>
  value
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);

const noticeForOidcReturn = (state: OidcReturnState | undefined): OidcNotice | null => {
  if (state === 'linked') return { error: false, text: 'Single sign-on account linked.' };

  if (state === 'error') {
    return {
      error: true,
      text: 'Could not link your single sign-on account. Check your provider settings and try again.',
    };
  }

  return null;
};

type OidcErrorField = 'displayName' | 'issuerUrl' | 'clientId' | 'clientSecret' | 'scopes';

type OidcFieldErrors = Partial<Record<OidcErrorField, string>>;

const isOidcErrorField = (value: PropertyKey | undefined): value is OidcErrorField =>
  value === 'displayName' ||
  value === 'issuerUrl' ||
  value === 'clientId' ||
  value === 'clientSecret' ||
  value === 'scopes';

const nextDraftForPreset = (current: OidcDraft, nextId: OidcPresetId): OidcDraft => {
  const previous = oidcPreset(current.preset);
  const next = oidcPreset(nextId);

  const keepIssuer =
    Boolean(current.issuerUrl) &&
    current.issuerUrl !== previous.defaultIssuerUrl &&
    next.defaultIssuerUrl === undefined;

  return {
    ...current,
    preset: next.id,
    displayName: next.name,
    issuerUrl: next.defaultIssuerUrl ?? (keepIssuer ? current.issuerUrl : ''),
    scopes: next.defaultScopes.join(' '),
  };
};

const toConfigPayload = (draft: OidcDraft, linked: boolean) => ({
  preset: draft.preset,
  displayName: draft.displayName.trim(),
  issuerUrl: draft.issuerUrl.trim(),
  clientId: draft.clientId.trim(),
  ...(draft.clientSecret ? { clientSecret: draft.clientSecret } : {}),
  ...(draft.clearClientSecret ? { clearClientSecret: true } : {}),
  scopes: parseScopes(draft.scopes),
  enabled: linked ? draft.enabled : false,
});

const oidcFieldErrors = (draft: OidcDraft, linked: boolean): OidcFieldErrors => {
  const parsed = OidcConfigInputSchema.safeParse(toConfigPayload(draft, linked));

  if (parsed.success) return {};

  const errors: OidcFieldErrors = {};

  for (const issue of parsed.error.issues) {
    const field = issue.path[0];

    if (isOidcErrorField(field) && !errors[field]) errors[field] = issue.message;
  }

  return errors;
};

const visibleFieldError = (
  error: string | undefined,
  meta: { isDirty: boolean; isTouched: boolean },
  value: string,
) => (error && (meta.isDirty || meta.isTouched || value.length > 0) ? error : undefined);

const checkOidcDraft = (draft: OidcDraft, linked: boolean) => {
  const parsed = OidcConfigInputSchema.safeParse(toConfigPayload(draft, linked));

  if (!parsed.success) return parsed.error.issues[0]?.message ?? 'Check provider fields.';

  return draft.password ? undefined : 'Enter your current password.';
};

type PresetPickerProps = {
  preset: OidcPresetId;
  disabled: boolean;
  onSelect: (next: OidcPresetId) => void;
};

const PresetSwatch: FC<{ item: ReturnType<typeof oidcPreset> }> = ({ item }) => (
  <span
    className="oidc-preset-swatch"
    style={cssVars({ '--oidc-bg': item.color, '--oidc-ink': item.ink })}
    aria-hidden="true"
  >
    <Suspense fallback={null}>
      <OidcPresetIcon preset={item.id} size={14} />
    </Suspense>
  </span>
);

const PresetPicker: FC<PresetPickerProps> = ({ preset, disabled, onSelect }) => {
  const current = oidcPreset(preset);

  return (
    <Select
      className="field"
      value={preset}
      isDisabled={disabled}
      onChange={(key) => {
        const found = OIDC_PRESETS.find((item) => item.id === key);

        if (found) onSelect(found.id);
      }}
    >
      <Label>Identity provider</Label>
      <Button className="select-trigger">
        <SelectValue>
          {() => (
            <span className="oidc-preset-option">
              <PresetSwatch item={current} />
              <span className="option-label">{current.name}</span>
            </span>
          )}
        </SelectValue>
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox>
          {OIDC_PRESETS.map((item) => (
            <ListBoxItem key={item.id} id={item.id} textValue={item.name}>
              {({ isSelected }) => (
                <>
                  <PresetSwatch item={item} />
                  <span className="option-label">{item.name}</span>
                  {isSelected && <Check size={16} aria-hidden="true" />}
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
};

const useOidcMutations = (
  status: OidcStatus,
  onStatus: (next: OidcStatus, text: string) => void,
  onNotice: (notice: OidcNotice | null) => void,
  onChanged?: () => Promise<unknown> | void,
) => {
  const [removeOpen, setRemoveOpen] = useState(false);

  const save = useMutation({
    mutationFn: (draft: OidcDraft) =>
      saveOidcConfig(toConfigPayload(draft, status.linked), draft.password),
    onMutate: () => onNotice(null),
    onSuccess: async (saved) => {
      onStatus(saved, 'Single sign-on settings saved.');
      await onChanged?.();
    },
    onError: (cause) => onNotice({ error: true, text: errorText(cause) }),
  });

  const link = useMutation({
    mutationFn: async (password: string) => {
      const { url } = await startOidcLink(password);

      window.location.assign(url);
    },
    onMutate: () => onNotice(null),
    onError: (cause) => onNotice({ error: true, text: errorText(cause) }),
  });

  const unlink = useMutation({
    mutationFn: unlinkOidc,
    onMutate: () => onNotice(null),
    onSuccess: async (next) => {
      onStatus(next, 'Single sign-on account unlinked.');
      await onChanged?.();
    },
    onError: (cause) => onNotice({ error: true, text: errorText(cause) }),
  });

  const remove = useMutation({
    mutationFn: deleteOidcConfig,
    onSuccess: async (next) => {
      onStatus(next, 'Single sign-on provider removed.');
      setRemoveOpen(false);
      await onChanged?.();
    },
  });

  const busy = save.isPending || link.isPending || unlink.isPending || remove.isPending;

  return { save, link, unlink, remove, busy, removeOpen, setRemoveOpen };
};

const useOidcForm = (
  status: OidcStatus,
  disabled: boolean,
  onSave: (draft: OidcDraft) => Promise<unknown>,
) =>
  useForm({
    ...draftForm(draftFromStatus(status), (draft) => checkOidcDraft(draft, status.linked)),
    onSubmit: async ({ value }) => {
      if (disabled) return;

      await onSave(value);
    },
  });

type OidcFormApi = ReturnType<typeof useOidcForm>;

type OidcIssuerFieldProps = {
  form: OidcFormApi;
  placeholder: string;
  hint: string;
  error?: string;
  disabled: boolean;
};

const OidcIssuerField: FC<OidcIssuerFieldProps> = ({
  form,
  placeholder,
  hint,
  error,
  disabled,
}) => (
  <form.Field name="issuerUrl">
    {(field) => {
      const shownError = visibleFieldError(error, field.state.meta, field.state.value);

      return (
        <TextField
          className="field"
          value={field.state.value}
          onChange={field.handleChange}
          onBlur={field.handleBlur}
          maxLength={OIDC_FIELD_LIMITS.issuerUrl}
          isRequired
          isDisabled={disabled}
          isInvalid={Boolean(shownError)}
          data-setting-field
        >
          <Label>Issuer URL</Label>
          <Input noPasswordManager placeholder={placeholder} />
          <Text slot="description">{hint}</Text>
          <FieldError>{shownError}</FieldError>
        </TextField>
      );
    }}
  </form.Field>
);

type OidcProviderFieldsProps = {
  form: OidcFormApi;
  redirectUri: string;
  errors: OidcFieldErrors;
  disabled: boolean;
};

const OidcProviderFields: FC<OidcProviderFieldsProps> = ({
  form,
  redirectUri,
  errors,
  disabled,
}) => {
  const preset = useSelector(form.store, (state) => state.values.preset);
  const currentPreset = oidcPreset(preset);

  const selectPreset = (nextId: OidcPresetId) => {
    const updated = nextDraftForPreset(form.state.values, nextId);

    form.setFieldValue('preset', updated.preset);
    form.setFieldValue('displayName', updated.displayName);
    form.setFieldValue('issuerUrl', updated.issuerUrl);
    form.setFieldValue('scopes', updated.scopes);
  };

  return (
    <>
      <PresetPicker preset={preset} disabled={disabled} onSelect={selectPreset} />
      <CopyCode
        label="Redirect URI"
        code={redirectUri}
        description="Register this callback URL with your identity provider. It uses this instance's address from Settings, Instances."
      />
      <form.Field name="displayName">
        {(field) => {
          const shownError = visibleFieldError(
            errors.displayName,
            field.state.meta,
            field.state.value,
          );

          return (
            <TextField
              className="field"
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              maxLength={OIDC_FIELD_LIMITS.displayName}
              isRequired
              isDisabled={disabled}
              isInvalid={Boolean(shownError)}
              data-setting-field
            >
              <Label>Display name</Label>
              <Input noPasswordManager />
              <FieldError>{shownError}</FieldError>
            </TextField>
          );
        }}
      </form.Field>
      <OidcIssuerField
        form={form}
        placeholder={currentPreset.issuerPlaceholder}
        hint={currentPreset.issuerHint}
        error={errors.issuerUrl}
        disabled={disabled}
      />
    </>
  );
};

type OidcCredentialFieldsProps = {
  status: OidcStatus;
  form: OidcFormApi;
  errors: OidcFieldErrors;
  disabled: boolean;
};

const OidcSecretFields: FC<OidcCredentialFieldsProps> = ({ status, form, errors, disabled }) => {
  const clearClientSecret = useSelector(form.store, (state) => state.values.clearClientSecret);

  return (
    <>
      <form.Field name="clientSecret">
        {(field) => {
          const shownError = visibleFieldError(
            errors.clientSecret,
            field.state.meta,
            field.state.value,
          );

          return (
            <PasswordField
              label="Client secret (optional)"
              description={
                status.hasClientSecret
                  ? 'Saved. Leave blank to keep the current secret, or enter a new one.'
                  : 'Optional for public PKCE clients.'
              }
              autoComplete="off"
              noPasswordManager
              maxLength={OIDC_FIELD_LIMITS.clientSecret}
              value={field.state.value}
              onChange={(value) => {
                field.handleChange(value);
                form.setFieldValue('clearClientSecret', false);
              }}
              onBlur={field.handleBlur}
              isDisabled={disabled || clearClientSecret}
              isInvalid={Boolean(shownError)}
              errorMessage={shownError}
            />
          );
        }}
      </form.Field>
      {status.hasClientSecret && (
        <form.Field name="clearClientSecret">
          {(field) => (
            <CheckboxField
              isSelected={field.state.value}
              onChange={(checked) => {
                field.handleChange(checked);

                if (checked) form.setFieldValue('clientSecret', '');
              }}
              isDisabled={disabled}
            >
              <CheckboxButton className="checkbox">
                <span className="checkbox-indicator" aria-hidden="true">
                  <Check size={14} aria-hidden="true" />
                </span>
                Remove saved client secret
              </CheckboxButton>
            </CheckboxField>
          )}
        </form.Field>
      )}
    </>
  );
};

const OidcCredentialFields: FC<OidcCredentialFieldsProps> = ({
  status,
  form,
  errors,
  disabled,
}) => (
  <>
    <form.Field name="clientId">
      {(field) => {
        const shownError = visibleFieldError(errors.clientId, field.state.meta, field.state.value);

        return (
          <TextField
            className="field field-mono"
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            maxLength={OIDC_FIELD_LIMITS.clientId}
            isRequired
            isDisabled={disabled}
            isInvalid={Boolean(shownError)}
            data-setting-field
          >
            <Label>Client ID</Label>
            <Input noPasswordManager />
            <FieldError>{shownError}</FieldError>
          </TextField>
        );
      }}
    </form.Field>
    <form.Field name="scopes">
      {(field) => {
        const shownError = visibleFieldError(errors.scopes, field.state.meta, field.state.value);

        return (
          <TextField
            className="field field-mono"
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            isDisabled={disabled}
            isInvalid={Boolean(shownError)}
            data-setting-field
          >
            <Label>Scopes</Label>
            <Input noPasswordManager />
            <Text slot="description">Space-separated scopes requested during sign-in.</Text>
            <FieldError>{shownError}</FieldError>
          </TextField>
        );
      }}
    </form.Field>
    <OwnerUsername />
    <OidcSecretFields status={status} form={form} errors={errors} disabled={disabled} />
    <form.Field name="enabled">
      {(field) => (
        <SwitchField
          isSelected={status.linked && field.state.value}
          isDisabled={disabled || !status.linked}
          onChange={field.handleChange}
        >
          <SwitchButton className="switch">
            <span>Show on sign-in screen</span>
            <span className="switch-track" aria-hidden="true" />
          </SwitchButton>
        </SwitchField>
      )}
    </form.Field>
    {!status.linked && (
      <p className="settings-section-description">
        Save your provider settings and link your account to enable single sign-on.
      </p>
    )}
    <OidcPasswordField form={form} disabled={disabled} />
  </>
);

const OidcPasswordField: FC<Pick<OidcCredentialFieldsProps, 'form' | 'disabled'>> = ({
  form,
  disabled,
}) => (
  <form.Field name="password">
    {(field) => (
      <PasswordField
        label="Current password"
        description="Saving or linking a provider needs your password, not just this session."
        autoComplete="current-password"
        value={field.state.value}
        onChange={field.handleChange}
        isDisabled={disabled}
        isRequired
      />
    )}
  </form.Field>
);

type OidcActionsRowProps = {
  status: OidcStatus;
  saving: boolean;
  linking: boolean;
  unlinking: boolean;
  canSave: boolean;
  disabled: boolean;
  linkAt?: string;
  onLink: () => void;
  onUnlink: () => void;
  onRequestRemove: () => void;
};

const OidcActionsRow: FC<OidcActionsRowProps> = ({
  status,
  saving,
  linking,
  unlinking,
  canSave,
  disabled,
  linkAt,
  onLink,
  onUnlink,
  onRequestRemove,
}) => (
  <div className="settings-actions">
    <Button className="button button-primary" type="submit" isDisabled={!canSave}>
      {saving ? 'Saving...' : 'Save settings'}
    </Button>
    {status.configured && !status.linked && linkAt && (
      <Link
        className="button"
        href={`${linkAt}/settings/account`}
        target="_blank"
        rel="noreferrer"
        isDisabled={disabled}
      >
        <ExternalLink size={15} aria-hidden="true" />
        Link at {new URL(linkAt).host}
      </Link>
    )}
    {status.configured && !status.linked && !linkAt && (
      <Button className="button" isDisabled={disabled} onPress={onLink}>
        <ExternalLink size={15} aria-hidden="true" />
        {linking ? 'Redirecting...' : 'Connect & link account'}
      </Button>
    )}
    {status.linked && (
      <Button className="button" isDisabled={disabled} onPress={onUnlink}>
        <Link2Off size={15} aria-hidden="true" />
        {unlinking ? 'Unlinking...' : 'Unlink account'}
      </Button>
    )}
    {status.configured && (
      <Button className="button button-danger" isDisabled={disabled} onPress={onRequestRemove}>
        <Trash2 size={15} aria-hidden="true" />
        Remove provider
      </Button>
    )}
  </div>
);

type OidcCardHeaderProps = {
  status: OidcStatus;
  notice: OidcNotice | null;
};

const OidcCardHeader: FC<OidcCardHeaderProps> = ({ status, notice }) => {
  const boundIdentity = status.boundEmail ?? status.boundSubject;

  return (
    <>
      <h3>
        <span className="auth-legend-row">
          <span>Single sign-on (OIDC)</span>
          {status.linked && <span className="badge badge-accent">Linked</span>}
        </span>
      </h3>
      <p className="settings-section-description">
        Connect an OpenID Connect identity provider. Your local password still works.
      </p>
      {status.linked && boundIdentity && (
        <p className="settings-section-description">
          Linked account: <strong>{boundIdentity}</strong>
        </p>
      )}
      {notice &&
        (notice.error ? (
          <ErrorNotice>{notice.text}</ErrorNotice>
        ) : (
          <p className="notice" role="status">
            {notice.text}
          </p>
        ))}
    </>
  );
};

type OidcConfigFormProps = {
  passwordConfigured: boolean;
  status: OidcStatus;
  publicOrigin?: string;
  notice: OidcNotice | null;
  connected: boolean;
  onStatus: (next: OidcStatus, text: string) => void;
  onNotice: (notice: OidcNotice | null) => void;
  onChanged?: () => Promise<unknown> | void;
};

const OidcConfigForm: FC<OidcConfigFormProps> = ({
  passwordConfigured,
  status,
  publicOrigin,
  notice,
  connected,
  onStatus,
  onNotice,
  onChanged,
}) => {
  const mutations = useOidcMutations(status, onStatus, onNotice, onChanged);
  const disabled = !connected || !passwordConfigured || mutations.busy;
  const form = useOidcForm(status, disabled, (draft) => mutations.save.mutateAsync(draft));
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  const fieldErrors = useSelector(form.store, (state) =>
    oidcFieldErrors(state.values, status.linked),
  );

  const pageOrigin = browserOrigin() ?? '';
  const linkOrigin = publicOrigin ?? pageOrigin;

  return (
    <section
      className="settings-subsection auth-security-subsection"
      data-setting-id="account.oidc"
    >
      <OidcCardHeader status={status} notice={notice} />
      {!passwordConfigured && (
        <p className="settings-section-description">
          Set a password first to connect single sign-on.
        </p>
      )}
      <Form className="auth-oidc-form" method="post" onSubmit={onDraftSubmit(form)}>
        <OidcProviderFields
          form={form}
          redirectUri={`${linkOrigin}${OIDC_CALLBACK_PATH}`}
          errors={fieldErrors}
          disabled={disabled}
        />
        <OidcCredentialFields
          status={status}
          form={form}
          errors={fieldErrors}
          disabled={disabled}
        />
        <OidcActionsRow
          status={status}
          saving={mutations.save.isPending}
          linking={mutations.link.isPending}
          unlinking={mutations.unlink.isPending}
          canSave={!disabled && canSubmit}
          disabled={disabled}
          {...(linkOrigin === pageOrigin ? {} : { linkAt: linkOrigin })}
          onLink={() => mutations.link.mutate(form.state.values.password)}
          onUnlink={() => mutations.unlink.mutate()}
          onRequestRemove={() => {
            mutations.remove.reset();
            mutations.setRemoveOpen(true);
          }}
        />
      </Form>
      <ConfirmDialog
        isOpen={mutations.removeOpen}
        onOpenChange={(open) => {
          mutations.setRemoveOpen(open);

          if (!open) mutations.remove.reset();
        }}
        title="Remove single sign-on provider"
        confirmLabel="Remove provider"
        pendingLabel="Removing..."
        pending={mutations.remove.isPending}
        error={mutations.remove.error}
        onConfirm={() => mutations.remove.mutate()}
      >
        <p>
          Remove <strong>{status.displayName}</strong>? You will still be able to sign in with your
          local password or passkeys.
        </p>
      </ConfirmDialog>
    </section>
  );
};

export const OidcSettingsCard: FC<OidcSettingsCardProps> = ({
  passwordConfigured,
  oidc,
  publicOrigin,
  oidcReturn,
  onClearOidcReturn,
  connected = true,
  onChanged,
}) => {
  const [override, setOverride] = useState<{ source?: OidcStatus; value: OidcStatus } | null>(null);
  const [notice, setNotice] = useState<OidcNotice | null>(() => noticeForOidcReturn(oidcReturn));
  const [seenReturn, setSeenReturn] = useState(oidcReturn);

  if (oidcReturn !== seenReturn) {
    setSeenReturn(oidcReturn);

    const nextNotice = noticeForOidcReturn(oidcReturn);

    if (nextNotice) setNotice(nextNotice);
  }

  useEffect(() => {
    if (oidcReturn) onClearOidcReturn?.();
  }, [oidcReturn, onClearOidcReturn]);

  const status =
    override && override.source === oidc ? override.value : (oidc ?? EMPTY_OIDC_STATUS);

  return (
    <OidcConfigForm
      key={statusKey(status)}
      passwordConfigured={passwordConfigured}
      status={status}
      {...(publicOrigin ? { publicOrigin } : {})}
      notice={notice}
      connected={connected}
      onStatus={(next, text) => {
        setOverride({ source: oidc, value: next });
        setNotice({ error: false, text });
      }}
      onNotice={setNotice}
      onChanged={onChanged}
    />
  );
};
