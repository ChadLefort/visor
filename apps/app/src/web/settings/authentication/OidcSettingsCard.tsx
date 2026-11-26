import {
  EMPTY_OIDC_STATUS,
  OIDC_PRESETS,
  oidcPreset,
  type OidcPresetId,
  type OidcStatus,
} from '@visor/shared/oidc';
import { errorText } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { PasswordField } from '@visor/ui/PasswordField';
import { Check, ChevronDown, ExternalLink, Link2Off, Trash2 } from 'lucide-react';
import {
  type CSSProperties,
  type FC,
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Checkbox,
  Form,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Switch,
  Text,
  TextField,
} from 'react-aria-components';

import {
  deleteOidcConfig,
  saveOidcConfig,
  startOidcLink,
  unlinkOidc,
} from '@/web/auth/auth-client';
import { CopyCode } from '@/web/shared/CopyCode';
import '../assets/checkbox.css';

const OidcPresetIcon = lazy(() =>
  import('@/web/auth/oidc-presets').then((module) => ({ default: module.OidcPresetIcon })),
);

type OidcSettingsCardProps = {
  oidc?: OidcStatus;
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
};

type OidcNotice = { error: boolean; text: string };

type OidcBusy = 'save' | 'link' | 'unlink' | 'delete' | null;

const draftFromStatus = (status: OidcStatus): OidcDraft => ({
  preset: status.preset,
  displayName: status.displayName,
  issuerUrl: status.issuerUrl,
  clientId: status.clientId,
  clientSecret: '',
  clearClientSecret: false,
  scopes: status.scopes.join(' '),
  enabled: status.enabled,
});

const parseScopes = (value: string) =>
  value
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);

const readReturnNotice = (): OidcNotice | null => {
  if (typeof window === 'undefined') return null;

  const state = new URLSearchParams(window.location.search).get('oidc');

  if (state === 'linked') return { error: false, text: 'Single sign-on account linked.' };

  if (state === 'error') {
    return {
      error: true,
      text: 'Could not link your single sign-on account. Check your provider settings and try again.',
    };
  }

  return null;
};

const clearOidcQueryParam = () => {
  if (typeof window === 'undefined') return;

  const url = new URL(window.location.href);

  if (!url.searchParams.has('oidc')) return;

  url.searchParams.delete('oidc');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
};

const subscribeNoop = () => () => {};

const useRedirectUri = () =>
  useSyncExternalStore(
    subscribeNoop,
    () => `${window.location.origin}/api/auth/oidc/callback`,
    () => '/api/auth/oidc/callback',
  );

const nextDraftForPreset = (current: OidcDraft, nextId: OidcPresetId): OidcDraft => {
  const previous = oidcPreset(current.preset);
  const next = oidcPreset(nextId);

  const keepIssuer =
    Boolean(current.issuerUrl) &&
    current.issuerUrl !== previous.defaultIssuerUrl &&
    !next.defaultIssuerUrl;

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

type PresetPickerProps = {
  preset: OidcPresetId;
  disabled: boolean;
  onSelect: (next: OidcPresetId) => void;
};

const PresetPicker: FC<PresetPickerProps> = ({ preset, disabled, onSelect }) => {
  const current = oidcPreset(preset);

  return (
    <Select
      className="field"
      selectedKey={preset}
      isDisabled={disabled}
      onSelectionChange={(key) => {
        if (typeof key === 'string') onSelect(key as OidcPresetId);
      }}
    >
      <Label>Identity provider</Label>
      <Button className="select-trigger">
        <span className="oidc-preset-option">
          <span
            className="oidc-preset-swatch"
            style={{ '--oidc-bg': current.color, '--oidc-ink': current.ink } as CSSProperties}
            aria-hidden="true"
          >
            <Suspense fallback={null}>
              <OidcPresetIcon preset={current.id} size={14} />
            </Suspense>
          </span>
          <SelectValue />
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox>
          {OIDC_PRESETS.map((item) => (
            <ListBoxItem key={item.id} id={item.id} textValue={item.name}>
              {({ isSelected }) => (
                <>
                  <span
                    className="oidc-preset-swatch"
                    style={{ '--oidc-bg': item.color, '--oidc-ink': item.ink } as CSSProperties}
                    aria-hidden="true"
                  >
                    <Suspense fallback={null}>
                      <OidcPresetIcon preset={item.id} size={14} />
                    </Suspense>
                  </span>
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

const useOidcActions = (
  status: OidcStatus,
  draft: OidcDraft,
  connected: boolean,
  onStatus: (next: OidcStatus, text: string) => void,
  onNotice: (notice: OidcNotice | null) => void,
  onChanged?: () => Promise<unknown> | void,
) => {
  const [busy, setBusy] = useState<OidcBusy>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeError, setRemoveError] = useState<unknown>(null);

  const canSave =
    connected &&
    busy === null &&
    Boolean(draft.displayName.trim()) &&
    Boolean(draft.issuerUrl.trim()) &&
    Boolean(draft.clientId.trim());

  const save = async () => {
    if (!canSave) return;

    setBusy('save');
    onNotice(null);

    try {
      const saved = await saveOidcConfig(toConfigPayload(draft, status.linked));

      onStatus(saved, 'Single sign-on settings saved.');
      await onChanged?.();
    } catch (cause) {
      onNotice({ error: true, text: errorText(cause) });
    }

    setBusy(null);
  };

  const linkAccount = async () => {
    if (!connected || busy !== null || !status.configured) return;

    setBusy('link');
    onNotice(null);

    try {
      const { url } = await startOidcLink();

      window.location.assign(url);
    } catch (cause) {
      onNotice({ error: true, text: errorText(cause) });
      setBusy(null);
    }
  };

  const unlinkAccount = async () => {
    if (!connected || busy !== null || !status.linked) return;

    setBusy('unlink');
    onNotice(null);

    try {
      onStatus(await unlinkOidc(), 'Single sign-on account unlinked.');
      await onChanged?.();
    } catch (cause) {
      onNotice({ error: true, text: errorText(cause) });
    }

    setBusy(null);
  };

  const removeProvider = async () => {
    if (!connected || busy !== null) return;

    setBusy('delete');
    setRemoveError(null);

    try {
      onStatus(await deleteOidcConfig(), 'Single sign-on provider removed.');
      setRemoveOpen(false);
      await onChanged?.();
    } catch (cause) {
      setRemoveError(cause);
    }

    setBusy(null);
  };

  return {
    busy,
    canSave,
    removeOpen,
    setRemoveOpen,
    removeError,
    setRemoveError,
    save,
    linkAccount,
    unlinkAccount,
    removeProvider,
  };
};

type OidcFieldsProps = {
  status: OidcStatus;
  draft: OidcDraft;
  disabled: boolean;
  onChange: (updater: (current: OidcDraft) => OidcDraft) => void;
};

const OidcProviderFields: FC<OidcFieldsProps> = ({ draft, disabled, onChange }) => {
  const currentPreset = oidcPreset(draft.preset);
  const redirectUri = useRedirectUri();

  return (
    <>
      <PresetPicker
        preset={draft.preset}
        disabled={disabled}
        onSelect={(next) => onChange((current) => nextDraftForPreset(current, next))}
      />
      <CopyCode
        label="Redirect URI"
        code={redirectUri}
        description="Register this callback URL with your identity provider."
      />
      <TextField
        className="field"
        value={draft.displayName}
        onChange={(displayName) => onChange((current) => ({ ...current, displayName }))}
        maxLength={64}
        isRequired
        isDisabled={disabled}
        data-setting-field
      >
        <Label>Display name</Label>
        <Input noPasswordManager />
      </TextField>
      <TextField
        className="field"
        value={draft.issuerUrl}
        onChange={(issuerUrl) => onChange((current) => ({ ...current, issuerUrl }))}
        maxLength={512}
        isRequired
        isDisabled={disabled}
        data-setting-field
      >
        <Label>Issuer URL</Label>
        <Input noPasswordManager placeholder={currentPreset.issuerPlaceholder} />
        <Text slot="description">{currentPreset.issuerHint}</Text>
      </TextField>
    </>
  );
};

const OidcCredentialFields: FC<OidcFieldsProps> = ({ status, draft, disabled, onChange }) => (
  <>
    <TextField
      className="field field-mono"
      value={draft.clientId}
      onChange={(clientId) => onChange((current) => ({ ...current, clientId }))}
      maxLength={256}
      isRequired
      isDisabled={disabled}
      data-setting-field
    >
      <Label>Client ID</Label>
      <Input noPasswordManager />
    </TextField>
    <PasswordField
      label="Client secret (optional)"
      description={
        status.hasClientSecret
          ? 'Saved. Leave blank to keep the current secret, or enter a new one.'
          : 'Optional for public PKCE clients.'
      }
      autoComplete="off"
      maxLength={512}
      value={draft.clientSecret}
      onChange={(clientSecret) =>
        onChange((current) => ({ ...current, clientSecret, clearClientSecret: false }))
      }
      isDisabled={disabled || draft.clearClientSecret}
      data-setting-field
    />
    {status.hasClientSecret && (
      <Checkbox
        className="settings-checkbox"
        isSelected={draft.clearClientSecret}
        onChange={(clearClientSecret) =>
          onChange((current) => ({
            ...current,
            clearClientSecret,
            clientSecret: clearClientSecret ? '' : current.clientSecret,
          }))
        }
        isDisabled={disabled}
      >
        <span className="settings-check-indicator" aria-hidden="true">
          <Check size={14} aria-hidden="true" />
        </span>
        Remove saved client secret
      </Checkbox>
    )}
    <TextField
      className="field field-mono"
      value={draft.scopes}
      onChange={(scopes) => onChange((current) => ({ ...current, scopes }))}
      isDisabled={disabled}
      data-setting-field
    >
      <Label>Scopes</Label>
      <Input noPasswordManager />
      <Text slot="description">Space-separated scopes requested during sign-in.</Text>
    </TextField>
    <Switch
      className="switch"
      isSelected={status.linked && draft.enabled}
      isDisabled={disabled || !status.linked}
      onChange={(enabled) => onChange((current) => ({ ...current, enabled }))}
    >
      <span>Show on sign-in screen</span>
      <span className="switch-track" aria-hidden="true" />
    </Switch>
    {!status.linked && (
      <p className="settings-section-description">
        Save your provider settings and link your account to enable single sign-on.
      </p>
    )}
  </>
);

type OidcActionsRowProps = {
  status: OidcStatus;
  busy: OidcBusy;
  canSave: boolean;
  disabled: boolean;
  onLink: () => void;
  onUnlink: () => void;
  onRequestRemove: () => void;
};

const OidcActionsRow: FC<OidcActionsRowProps> = ({
  status,
  busy,
  canSave,
  disabled,
  onLink,
  onUnlink,
  onRequestRemove,
}) => (
  <div className="settings-actions">
    <Button className="button button-primary" type="submit" isDisabled={!canSave}>
      {busy === 'save' ? 'Saving...' : 'Save settings'}
    </Button>
    {status.configured && !status.linked && (
      <Button className="button" isDisabled={disabled} onPress={onLink}>
        <ExternalLink size={15} aria-hidden="true" />
        {busy === 'link' ? 'Redirecting...' : 'Connect & link account'}
      </Button>
    )}
    {status.linked && (
      <Button className="button" isDisabled={disabled} onPress={onUnlink}>
        <Link2Off size={15} aria-hidden="true" />
        {busy === 'unlink' ? 'Unlinking...' : 'Unlink account'}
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
      <legend>
        <span className="auth-legend-row">
          <span>Single sign-on (OIDC)</span>
          {status.linked && <span className="badge badge-accent">Linked</span>}
        </span>
      </legend>
      <p className="settings-section-description">
        Connect an OpenID Connect identity provider. Your local password always remains available as
        a fallback.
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

export const OidcSettingsCard: FC<OidcSettingsCardProps> = ({
  oidc,
  connected = true,
  onChanged,
}) => {
  const initial = oidc ?? EMPTY_OIDC_STATUS;
  const [status, setStatus] = useState<OidcStatus>(initial);
  const [draft, setDraft] = useState<OidcDraft>(() => draftFromStatus(initial));
  const [notice, setNotice] = useState<OidcNotice | null>(readReturnNotice);

  useEffect(() => {
    clearOidcQueryParam();
  }, []);

  const applyStatus = (next: OidcStatus, text: string) => {
    setStatus(next);
    setDraft(draftFromStatus(next));
    setNotice({ error: false, text });
  };

  const actions = useOidcActions(status, draft, connected, applyStatus, setNotice, onChanged);
  const disabled = !connected || actions.busy !== null;

  return (
    <Form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        void actions.save();
      }}
    >
      <fieldset className="settings-section authentication-group" data-setting-id="account.oidc">
        <OidcCardHeader status={status} notice={notice} />
        <OidcProviderFields status={status} draft={draft} disabled={disabled} onChange={setDraft} />
        <OidcCredentialFields
          status={status}
          draft={draft}
          disabled={disabled}
          onChange={setDraft}
        />
        <OidcActionsRow
          status={status}
          busy={actions.busy}
          canSave={actions.canSave}
          disabled={disabled}
          onLink={() => void actions.linkAccount()}
          onUnlink={() => void actions.unlinkAccount()}
          onRequestRemove={() => {
            actions.setRemoveError(null);
            actions.setRemoveOpen(true);
          }}
        />
      </fieldset>
      <ConfirmDialog
        isOpen={actions.removeOpen}
        onOpenChange={(open) => {
          actions.setRemoveOpen(open);

          if (!open) actions.setRemoveError(null);
        }}
        title="Remove single sign-on provider"
        confirmLabel="Remove provider"
        pendingLabel="Removing..."
        pending={actions.busy === 'delete'}
        error={actions.removeError}
        onConfirm={() => void actions.removeProvider()}
      >
        <p>
          Remove <strong>{status.displayName}</strong>? You will still be able to sign in with your
          local password or passkeys.
        </p>
      </ConfirmDialog>
    </Form>
  );
};
