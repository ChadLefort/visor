import {
  type AuthenticationMetadata,
  AuthenticationMetadataSchema,
  type AuthenticationSource,
} from '@visor/shared/auth';
import { Button } from '@visor/ui/controls';
import { type FC, useRef, useState } from 'react';
import * as z from 'zod/mini';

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

const AUTH_SOURCE_LABELS: Record<AuthenticationSource, string> = {
  password: 'Password',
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
      return { error: false, text: 'Password changed. Other password sessions were signed out.' };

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

  return { details, operation, notice, perform, refresh };
};

type SignInDetailsProps = {
  details: AuthenticationMetadata | null;
  operation: Operation | null;
  refreshDisabled: boolean;
  onRefresh: () => Promise<void>;
};

const SignInDetails: FC<SignInDetailsProps> = ({
  details,
  operation,
  refreshDisabled,
  onRefresh,
}) => (
  <fieldset className="settings-section authentication-group" data-setting-id="account.signIn">
    <legend>Sign-in</legend>
    <dl className="authentication-metadata">
      <div>
        <dt>Password</dt>
        <dd>{passwordLabel(details)}</dd>
      </div>
      <div>
        <dt>Device sign-in</dt>
        <dd>{LOCAL_TRUST_LABELS[details?.localTrust ?? 'unavailable']}</dd>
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
    {!details && (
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

export const AuthenticationSettings: FC<AuthenticationSettingsProps> = ({
  metadata,
  onRefreshMetadata,
  onSetPassword,
  onChangePassword,
  onRevokeLocalTrust,
}) => {
  const { details, operation, notice, perform, refresh } = useAuthenticationActions(
    metadata,
    onRefreshMetadata,
  );

  const pending = operation !== null;

  return (
    <>
      <SignInDetails
        details={details}
        operation={operation}
        refreshDisabled={pending || !onRefreshMetadata}
        onRefresh={refresh}
      />
      {notice && <NoticeText notice={notice} />}
      {details?.passwordConfigured !== true && (
        <PasswordSetup
          key={
            details
              ? `password:${details.passwordConfigured}:${details.localTrust}:${details.authSource}`
              : 'password:unavailable'
          }
          metadata={details}
          disabled={pending || !onSetPassword || !canSetOwnerPassword(details)}
          pending={operation === 'password'}
          connected={Boolean(onSetPassword)}
          onSetPassword={(password) =>
            perform('password', () => configureOwnerPassword(details, password, onSetPassword))
          }
        />
      )}
      {details?.passwordConfigured === true && (
        <PasswordChange
          disabled={pending || !onChangePassword || !canChangeOwnerPassword(details)}
          pending={operation === 'change-password'}
          connected={Boolean(onChangePassword)}
          onChangePassword={(currentPassword, newPassword) =>
            perform('change-password', () =>
              changeOwnerPassword(details, currentPassword, newPassword, onChangePassword),
            )
          }
        />
      )}
      {details?.localTrust === 'enabled' && (
        <LocalTrustSettings
          key={
            details
              ? `trust:${details.passwordConfigured}:${details.localTrust}:${details.authSource}`
              : 'trust:unavailable'
          }
          metadata={details}
          disabled={pending || !onRevokeLocalTrust || !canRevokeLocalTrust(details)}
          pending={operation === 'revoke'}
          connected={Boolean(onRevokeLocalTrust)}
          onRevokeLocalTrust={(confirmed) =>
            perform('revoke', () => revokeOwnerLocalTrust(details, confirmed, onRevokeLocalTrust))
          }
        />
      )}
    </>
  );
};
