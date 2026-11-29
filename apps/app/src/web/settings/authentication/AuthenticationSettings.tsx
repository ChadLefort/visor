import {
  type AuthenticationMetadata,
  AuthenticationMetadataSchema,
  type AuthenticationSource,
} from '@visor/shared/auth';
import { Button } from '@visor/ui/controls';
import { Bone } from '@visor/ui/Skeleton';
import { ChevronRight } from 'lucide-react';
import { type FC, lazy, Suspense, useRef, useState } from 'react';
import { Disclosure, DisclosurePanel } from 'react-aria-components';
import * as z from 'zod/mini';

import { useRememberCounts, useRememberedCount } from '../remembered-counts';
import type { OidcReturnState } from '../routes';
import {
  type AuthenticationActionResult,
  canChangeOwnerPassword,
  canRevokeLocalTrust,
  canSetOwnerPassword,
  type ChangeOwnerPassword,
  changeOwnerPassword,
  configureOwnerPassword,
  refreshAuthenticationMetadata,
  type RevokeLocalTrust,
  revokeOwnerLocalTrust,
  type SetOwnerPassword,
} from './authentication';
import { LocalTrustSettings } from './LocalTrustSettings';
import { PasswordChange } from './PasswordChange';
import { PasswordSetup } from './PasswordSetup';
import '../assets/settings.css';
import './assets/authentication.css';

type AuthenticationSettingsProps = {
  metadata?: AuthenticationMetadata | null;
  /** While the sign-in details are read, when what they say is bones. */
  reading?: boolean;
  disallow?: readonly string[];
  oidcReturn?: OidcReturnState;
  onClearOidcReturn?: () => void;
  onRefreshMetadata?: () => Promise<AuthenticationMetadata>;
  onSetPassword?: SetOwnerPassword;
  onChangePassword?: ChangeOwnerPassword;
  onRevokeLocalTrust?: RevokeLocalTrust;
};

type MetadataReport = {
  source: AuthenticationMetadata | null | undefined;
  value: AuthenticationMetadata | null;
};

type Operation = 'password' | 'change-password' | 'revoke' | 'refresh';

const LOCAL_TRUST_LABELS: Record<AuthenticationMetadata['localTrust'], string> = {
  enabled: 'On for this app',
  disabled: 'Off',
  unavailable: 'Unavailable',
};

const TwoFactorCard = lazy(() =>
  import('./TwoFactorCard').then((module) => ({ default: module.TwoFactorCard })),
);

const PasskeysCard = lazy(() =>
  import('./PasskeysCard').then((module) => ({ default: module.PasskeysCard })),
);

const OidcSettingsCard = lazy(() =>
  import('./OidcSettingsCard').then((module) => ({ default: module.OidcSettingsCard })),
);

const AUTH_SOURCE_LABELS: Record<AuthenticationSource, string> = {
  password: 'Password',
  passkey: 'Passkey',
  oidc: 'Single sign-on',
  'trusted-local': 'Local app',
};

const passwordLabel = (details: AuthenticationMetadata | null | undefined) => {
  if (!details) return 'Unavailable';

  return details.passwordConfigured ? 'Configured' : 'Not configured';
};

type Notice = { error: boolean; text: string };

const currentDetails = (
  report: MetadataReport | null,
  metadata: AuthenticationMetadata | null | undefined,
) => {
  if (report && report.source === metadata) return report.value;

  return z.validate(AuthenticationMetadataSchema, metadata) ? metadata : null;
};

const actionNotice = (
  action: 'password' | 'change-password' | 'revoke',
  result: AuthenticationActionResult['status'],
): Notice => {
  if (action === 'change-password') {
    if (result === 'completed')
      return { error: false, text: 'Password changed. Other signed-in sessions were signed out.' };

    if (result === 'incorrect-password')
      return { error: true, text: 'Current password is incorrect.' };

    if (result === 'rate-limited')
      return { error: true, text: 'Too many attempts. Try again in a minute.' };

    return { error: true, text: 'Password could not be changed. Please try again.' };
  }

  if (result !== 'completed')
    return {
      error: true,
      text: 'The change could not be confirmed. Refresh sign-in details before trying again.',
    };

  return {
    error: false,
    text:
      action === 'password'
        ? 'Password set. Refresh details to confirm.'
        : 'Device sign-in turned off. Password sessions and running tasks are unchanged.',
  };
};

const useOperation = (metadata: AuthenticationMetadata | null | undefined) => {
  const [report, setReport] = useState<MetadataReport | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const busy = useRef(false);

  const start = (next: Operation) => {
    if (busy.current) return false;

    busy.current = true;
    setOperation(next);
    setNotice(null);

    if (next !== 'change-password') setReport({ source: metadata, value: null });

    return true;
  };

  const finish = () => {
    busy.current = false;
    setOperation(null);
  };

  return {
    details: currentDetails(report, metadata),
    operation,
    notice,
    setNotice,
    setReport,
    start,
    finish,
  };
};

const useAuthenticationActions = (
  metadata: AuthenticationMetadata | null | undefined,
  onRefreshMetadata: AuthenticationSettingsProps['onRefreshMetadata'],
) => {
  const { details, operation, notice, setNotice, setReport, start, finish } =
    useOperation(metadata);

  const perform = async (
    action: 'password' | 'change-password' | 'revoke',
    request: () => Promise<AuthenticationActionResult>,
  ) => {
    if (!start(action)) return;

    const result = await request();

    finish();
    setNotice(actionNotice(action, result.status));
  };

  const refresh = async () => {
    if (!onRefreshMetadata || !start('refresh')) return;

    const result = await refreshAuthenticationMetadata(onRefreshMetadata);

    finish();

    if (result.status === 'completed') {
      setReport({ source: metadata, value: result.metadata });
      setNotice({ error: false, text: 'Sign-in details refreshed.' });

      return;
    }

    setNotice({ error: true, text: 'Sign-in details could not be refreshed.' });
  };

  const refreshSilently = async () => {
    if (!onRefreshMetadata) return;

    const result = await refreshAuthenticationMetadata(onRefreshMetadata);

    if (result.status === 'completed') setReport({ source: metadata, value: result.metadata });
  };

  return { details, operation, notice, perform, refresh, refreshSilently };
};

type SignInDetailsProps = {
  details: AuthenticationMetadata | null;
  reading: boolean;
  operation: Operation | null;
  refreshDisabled: boolean;
  onRefresh: () => Promise<void>;
};

const SignInDetails: FC<SignInDetailsProps> = ({
  details,
  reading,
  operation,
  refreshDisabled,
  onRefresh,
}) => (
  <fieldset className="settings-section authentication-group" data-setting-id="account.signIn">
    <legend>Sign-in</legend>
    <dl className="authentication-metadata">
      <div>
        <dt>Password</dt>
        <dd>
          {reading ? (
            <Bone width="13ch" className="settings-inline-bone" />
          ) : (
            passwordLabel(details)
          )}
        </dd>
      </div>
      <div>
        <dt>Device sign-in</dt>
        <dd>
          {reading ? (
            <Bone width="15ch" className="settings-inline-bone" />
          ) : (
            LOCAL_TRUST_LABELS[details?.localTrust ?? 'unavailable']
          )}
        </dd>
      </div>
      {details?.authSource && (
        <div>
          <dt>Signed in with</dt>
          <dd>{AUTH_SOURCE_LABELS[details.authSource]}</dd>
        </div>
      )}
    </dl>
    <div className="settings-action-row">
      <p className="settings-section-description">Browsers still sign in with your password.</p>
      <Button
        className="button"
        onPress={() => {
          void onRefresh();
        }}
        isDisabled={refreshDisabled}
      >
        {operation === 'refresh' ? 'Refreshing...' : 'Refresh'}
      </Button>
    </div>
    {!details && !reading && (
      <p role="status">Sign-in details are unavailable. Refresh before changing them.</p>
    )}
  </fieldset>
);

type NoticeTextProps = { notice: Notice };

const NoticeText: FC<NoticeTextProps> = ({ notice }) => (
  <p
    className={notice.error ? 'notice notice-error' : 'notice'}
    role={notice.error ? 'alert' : 'status'}
  >
    {notice.text}
  </p>
);

type SignInMethodsProps = {
  details: AuthenticationMetadata;
  connected: boolean;
  oidcReturn?: OidcReturnState;
  onClearOidcReturn?: () => void;
  onChanged?: () => Promise<unknown> | void;
};

const SignInMethods: FC<SignInMethodsProps> = ({
  details,
  connected,
  oidcReturn,
  onClearOidcReturn,
  onChanged,
}) => (
  <Suspense fallback={null}>
    <TwoFactorCard
      passwordConfigured={details.passwordConfigured}
      enabled={Boolean(details.twoFactorEnabled)}
      connected={connected}
      onChanged={onChanged}
    />
    <PasskeysCard
      passwordConfigured={details.passwordConfigured}
      passkeyOrigins={
        details.passkeyOrigins ?? (details.passkeysAvailable === false ? [] : undefined)
      }
      connected={connected}
      onChanged={onChanged}
    />
    <OidcSettingsCard
      passwordConfigured={details.passwordConfigured}
      oidc={details.oidc}
      {...(details.publicOrigin ? { publicOrigin: details.publicOrigin } : {})}
      oidcReturn={oidcReturn}
      onClearOidcReturn={onClearOidcReturn}
      connected={connected}
      onChanged={onChanged}
    />
  </Suspense>
);

type SecurityDisclosureProps = {
  details: AuthenticationMetadata | null;
  connected: boolean;
  reading?: boolean;
  oidcReturn?: OidcReturnState;
  onClearOidcReturn?: () => void;
  onChanged?: () => Promise<unknown> | void;
};

const SecurityDisclosure: FC<SecurityDisclosureProps> = ({
  details,
  connected,
  reading = false,
  oidcReturn,
  onClearOidcReturn,
  onChanged,
}) => {
  const [open, setOpen] = useState(() => Boolean(oidcReturn));
  const [seenOidcReturn, setSeenOidcReturn] = useState(oidcReturn);

  if (oidcReturn !== seenOidcReturn) {
    setSeenOidcReturn(oidcReturn);

    if (oidcReturn) setOpen(true);
  }

  return (
    <fieldset className="settings-section authentication-group" data-setting-id="account.security">
      <legend>Additional sign-in methods</legend>
      <p className="settings-section-description">
        Two-factor authentication, passkeys and single sign-on with Authentik, Google, GitHub and
        more.
      </p>
      <Disclosure className="auth-security-disclosure" isExpanded={open} onExpandedChange={setOpen}>
        <Button slot="trigger" className="button button-quiet" isDisabled={reading || !details}>
          <ChevronRight size={16} aria-hidden="true" data-open={open || undefined} />
          {open ? 'Hide sign-in methods' : 'Manage 2FA, passkeys and SSO'}
        </Button>
        <DisclosurePanel className="auth-security-panel">
          {open && details && (
            <SignInMethods
              details={details}
              connected={connected}
              oidcReturn={oidcReturn}
              onClearOidcReturn={onClearOidcReturn}
              onChanged={onChanged}
            />
          )}
        </DisclosurePanel>
      </Disclosure>
    </fieldset>
  );
};

// While the sign-in details are read, the password and device sign-in sections as they were last
// time, their controls held until the details say what they can do.
const ReadingSections: FC = () => {
  const configured = useRememberedCount('account:password', 0) > 0;
  const trusted = useRememberedCount('account:localTrust', 1) > 0;
  const nothing = () => Promise.resolve();

  return (
    <>
      {configured ? (
        <PasswordChange disabled pending={false} connected onChangePassword={nothing} />
      ) : (
        <PasswordSetup
          reading
          metadata={null}
          disabled
          pending={false}
          connected
          onSetPassword={nothing}
        />
      )}
      <SecurityDisclosure details={null} connected reading />
      {trusted && (
        <LocalTrustSettings
          reading
          metadata={null}
          disabled
          pending={false}
          connected
          onRevokeLocalTrust={nothing}
        />
      )}
    </>
  );
};

type LoadedSectionsProps = Pick<
  AuthenticationSettingsProps,
  | 'disallow'
  | 'oidcReturn'
  | 'onClearOidcReturn'
  | 'onSetPassword'
  | 'onChangePassword'
  | 'onRevokeLocalTrust'
> &
  Pick<
    ReturnType<typeof useAuthenticationActions>,
    'details' | 'operation' | 'perform' | 'refreshSilently'
  > & {
    connected: boolean;
  };

type PasswordSectionProps = Pick<
  LoadedSectionsProps,
  'details' | 'operation' | 'perform' | 'disallow' | 'onSetPassword' | 'onChangePassword'
>;

const PasswordSection: FC<PasswordSectionProps> = ({
  details,
  operation,
  perform,
  disallow,
  onSetPassword,
  onChangePassword,
}) => {
  const pending = operation !== null;

  if (details?.passwordConfigured === true) {
    return (
      <PasswordChange
        disallow={disallow}
        disabled={pending || !onChangePassword || !canChangeOwnerPassword(details)}
        pending={operation === 'change-password'}
        connected={Boolean(onChangePassword)}
        onChangePassword={(currentPassword, newPassword) =>
          perform('change-password', () =>
            changeOwnerPassword(details, currentPassword, newPassword, onChangePassword),
          )
        }
      />
    );
  }

  return (
    <PasswordSetup
      key={
        details
          ? `password:${details.passwordConfigured}:${details.localTrust}:${details.authSource}`
          : 'password:unavailable'
      }
      metadata={details}
      disallow={disallow}
      disabled={pending || !onSetPassword || !canSetOwnerPassword(details)}
      pending={operation === 'password'}
      connected={Boolean(onSetPassword)}
      onSetPassword={(password) =>
        perform('password', () => configureOwnerPassword(details, password, onSetPassword))
      }
    />
  );
};

// Setting or changing the password, and device sign-in when it's on, as the details allow.
const LoadedSections: FC<LoadedSectionsProps> = ({
  details,
  operation,
  perform,
  refreshSilently,
  connected,
  disallow,
  oidcReturn,
  onClearOidcReturn,
  onSetPassword,
  onChangePassword,
  onRevokeLocalTrust,
}) => (
  <>
    <PasswordSection
      details={details}
      operation={operation}
      perform={perform}
      disallow={disallow}
      onSetPassword={onSetPassword}
      onChangePassword={onChangePassword}
    />
    <SecurityDisclosure
      details={details}
      connected={connected}
      oidcReturn={oidcReturn}
      onClearOidcReturn={onClearOidcReturn}
      onChanged={refreshSilently}
    />
    {details?.localTrust === 'enabled' && (
      <LocalTrustSettings
        key={`trust:${details.passwordConfigured}:${details.localTrust}:${details.authSource}`}
        metadata={details}
        disabled={operation !== null || !onRevokeLocalTrust || !canRevokeLocalTrust(details)}
        pending={operation === 'revoke'}
        connected={Boolean(onRevokeLocalTrust)}
        onRevokeLocalTrust={(confirmed) =>
          perform('revoke', () => revokeOwnerLocalTrust(details, confirmed, onRevokeLocalTrust))
        }
      />
    )}
  </>
);

export const AuthenticationSettings: FC<AuthenticationSettingsProps> = ({
  metadata,
  reading = false,
  onRefreshMetadata,
  ...actions
}) => {
  const { details, operation, notice, perform, refresh, refreshSilently } =
    useAuthenticationActions(metadata, onRefreshMetadata);

  useRememberCounts(
    details
      ? {
          'account:password': Number(details.passwordConfigured),
          'account:localTrust': Number(details.localTrust === 'enabled'),
        }
      : undefined,
  );

  return (
    <>
      <SignInDetails
        details={details}
        reading={reading}
        operation={operation}
        refreshDisabled={operation !== null || !onRefreshMetadata}
        onRefresh={refresh}
      />
      {notice && <NoticeText notice={notice} />}
      {reading ? (
        <ReadingSections />
      ) : (
        <LoadedSections
          {...actions}
          details={details}
          operation={operation}
          perform={perform}
          refreshSilently={refreshSilently}
          connected={Boolean(onRefreshMetadata)}
        />
      )}
    </>
  );
};
