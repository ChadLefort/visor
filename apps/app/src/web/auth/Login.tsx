import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cssVars } from '@visor/shared/appearance/css-vars';
import {
  OIDC_RETURN_PARAM,
  PASSWORD_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '@visor/shared/auth/auth';
import type { AuthMethods, Session, TwoFactorChallenge } from '@visor/shared/auth/auth';
import { NO_PASSWORD_COPY } from '@visor/shared/auth/owner-password';
import { docsUrl } from '@visor/shared/site';
import { errorText } from '@visor/ui/api';
import { Checkbox } from '@visor/ui/controls/Checkbox';
import { Input } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { draftForm, onDraftSubmit } from '@visor/ui/forms/form';
import { PasswordField } from '@visor/ui/forms/PasswordField';
import { LiveMascot } from '@visor/ui/marks/LiveMascot';
import { eyeOf, readAlong } from '@visor/ui/marks/mascot-eye';
import { ArrowRight, Fingerprint, KeyRound, RefreshCw } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import type { FC } from 'react';
import { Button, Form, Label, TextField } from 'react-aria-components';

import { TypedText } from '~/web/shared/TypedText';

import {
  getAuthMethods,
  isTwoFactorChallenge,
  signIn,
  startOidcSignIn,
  verifyPasskeyAuthentication,
} from './auth-client';
import { assertPasskey } from './passkey-assertion';
import { frameReturnPath } from './return-path';
import { replaceSession } from './session-cache';
import { TwoFactorStep } from './TwoFactorStep';
import './assets/login.css';

type Credentials = { username: string; password: string };

type Attempt = Credentials | 'passkey' | 'oidc';

const AUTH_METHODS_KEY = ['auth', 'methods'] as const;
const PASSWORD_DOCS_URL = docsUrl('install/signing-in/#password-sign-in');

const DEFAULT_AUTH_METHODS: AuthMethods = { password: true, passkey: false, oidc: null };

const OidcPresetIcon = lazy(() =>
  import('./oidc-presets').then((module) => ({ default: module.OidcPresetIcon })),
);

const oidcCallbackError = () =>
  new URLSearchParams(window.location.search).get(OIDC_RETURN_PARAM) === 'error'
    ? 'Single sign-on could not be completed. Sign in with your password or try again.'
    : null;

const useAuthMethods = () => {
  const query = useQuery({
    queryKey: AUTH_METHODS_KEY,
    queryFn: getAuthMethods,
    retry: false,
    staleTime: 60_000,
  });

  return {
    methods: query.data ?? DEFAULT_AUTH_METHODS,
    check: () => query.refetch({ throwOnError: true }),
  };
};

const webAuthnAvailable = () =>
  typeof PublicKeyCredential === 'function' && window.location.origin !== 'null';

const continueToOidc = async (rememberMe: boolean) => {
  const { url } = await startOidcSignIn({
    rememberMe,
    returnPath: frameReturnPath(window.location.search, window.location.origin),
  });

  window.location.assign(url);
};

const attemptSignIn = async (attempt: Attempt, rememberMe: boolean) => {
  if (attempt === 'oidc') return await continueToOidc(rememberMe);

  if (attempt === 'passkey') {
    return await verifyPasskeyAuthentication(await assertPasskey(), rememberMe);
  }

  return await signIn(attempt.username, attempt.password, rememberMe);
};

const completeSignIn = (client: ReturnType<typeof useQueryClient>, session: Session) => {
  void replaceSession(client, session);

  const back = frameReturnPath(window.location.search, window.location.origin);

  if (back) window.location.assign(back);
};

const useLoginFlow = () => {
  const client = useQueryClient();
  const [rememberMe, setRememberMe] = useState(true);
  const [challenge, setChallenge] = useState<TwoFactorChallenge | null>(null);
  const [callbackError] = useState(oidcCallbackError);

  const finishSignIn = (session: Session) => completeSignIn(client, session);

  const login = useMutation({
    mutationFn: (attempt: Attempt) => attemptSignIn(attempt, rememberMe),
    onSuccess: (result) => {
      if (!result) return;

      if (isTwoFactorChallenge(result)) setChallenge(result);
      else finishSignIn(result);
    },
  });

  const form = useForm({
    ...draftForm<Credentials>({ username: '', password: '' }, ({ username, password }) =>
      username.trim() && password ? undefined : 'Enter your username and password.',
    ),
    onSubmit: ({ value, formApi }) =>
      login.mutateAsync(value).finally(() => formApi.setFieldValue('password', '')),
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return {
    form,
    login,
    pending: login.isPending ? login.variables : undefined,
    rememberMe,
    setRememberMe,
    challenge,
    setChallenge,
    finishSignIn,
    canSubmit,
    callbackError,
  };
};

const NAME = 'Visor';

const readName = (brand: HTMLDivElement | null) =>
  brand
    ? readAlong(
        eyeOf(() => brand.querySelector('.mascot-pupil')),
        NAME.length,
      )
    : undefined;

type AlternativeMethodsProps = {
  methods: AuthMethods;
  pending?: Attempt;
  onStart: (attempt: 'passkey' | 'oidc') => void;
};

const AlternativeMethods: FC<AlternativeMethodsProps> = ({ methods, pending, onStart }) => {
  const showPasskey = methods.passkey && webAuthnAvailable();
  const busy = pending !== undefined;

  if (!showPasskey && !methods.oidc) return null;

  return (
    <>
      <div className="login-divider" role="separator">
        <span>or</span>
      </div>
      <div className="login-alternatives">
        {methods.oidc && (
          <Button
            className="button login-oidc-button"
            style={cssVars({ '--oidc-bg': methods.oidc.color, '--oidc-ink': methods.oidc.ink })}
            isDisabled={busy}
            onPress={() => onStart('oidc')}
          >
            <Suspense>
              <OidcPresetIcon preset={methods.oidc.preset} size={18} />
            </Suspense>
            {pending === 'oidc'
              ? `Continuing with ${methods.oidc.displayName}...`
              : `Sign in with ${methods.oidc.displayName}`}
          </Button>
        )}
        {showPasskey && (
          <Button className="button" isDisabled={busy} onPress={() => onStart('passkey')}>
            <Fingerprint size={18} aria-hidden="true" />
            {pending === 'passkey' ? 'Waiting for passkey...' : 'Sign in with passkey'}
          </Button>
        )}
      </div>
    </>
  );
};

type CredentialsFieldsProps = {
  form: ReturnType<typeof useLoginFlow>['form'];
};

const CredentialsFields: FC<CredentialsFieldsProps> = ({ form }) => (
  <>
    <form.Field name="username">
      {(field) => (
        <TextField
          className="field"
          name="username"
          autoComplete="username"
          autoFocus
          isRequired
          minLength={USERNAME_MIN_LENGTH}
          maxLength={USERNAME_MAX_LENGTH}
          value={field.state.value}
          onChange={field.handleChange}
        >
          <Label>Username</Label>
          <Input />
        </TextField>
      )}
    </form.Field>
    <form.Field name="password">
      {(field) => (
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          isRequired
          maxLength={PASSWORD_MAX_LENGTH}
          value={field.state.value}
          onChange={field.handleChange}
        />
      )}
    </form.Field>
  </>
);

type PasswordLoginCardProps = {
  methods: AuthMethods;
  flow: ReturnType<typeof useLoginFlow>;
};

const PasswordLoginCard: FC<PasswordLoginCardProps> = ({ methods, flow }) => {
  const { form, login, pending } = flow;

  return (
    <Form className="login-card" onSubmit={onDraftSubmit(form)}>
      <header className="login-header">
        <KeyRound size={24} aria-hidden="true" />
        <h1>Sign in</h1>
      </header>
      <CredentialsFields form={form} />
      <Checkbox isSelected={flow.rememberMe} onChange={flow.setRememberMe}>
        Keep me signed in
      </Checkbox>
      {login.error ? (
        <ErrorNotice>{errorText(login.error)}</ErrorNotice>
      ) : (
        flow.callbackError && <ErrorNotice>{flow.callbackError}</ErrorNotice>
      )}
      <Button
        type="submit"
        className="button button-primary"
        isDisabled={!flow.canSubmit || login.isPending}
      >
        {typeof pending === 'object' ? 'Signing in...' : 'Sign in'}
        <ArrowRight size={19} aria-hidden="true" />
      </Button>
      <AlternativeMethods methods={methods} pending={pending} onStart={login.mutate} />
    </Form>
  );
};

// oxlint-disable-next-line visor/comments -- the server refuses to add either without a password
// Passkeys and single sign-on need a password first, so without one there's no way in to offer.
const NoPasswordCard: FC<{ onCheck: () => Promise<unknown> }> = ({ onCheck }) => {
  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- onCheck refetches the sign-in methods, which is all it changes.
  const check = useMutation({ mutationFn: onCheck });

  return (
    <section className="login-card">
      <header className="login-header">
        <KeyRound size={24} aria-hidden="true" />
        <h1>{NO_PASSWORD_COPY.title}</h1>
      </header>
      <p className="login-note">
        {NO_PASSWORD_COPY.about}{' '}
        <a href={PASSWORD_DOCS_URL} target="_blank" rel="noopener noreferrer">
          How signing in works
        </a>
      </p>
      {check.isSuccess && <ErrorNotice>{NO_PASSWORD_COPY.missing}</ErrorNotice>}
      {check.error && <ErrorNotice>{errorText(check.error)}</ErrorNotice>}
      <Button className="button" isDisabled={check.isPending} onPress={() => check.mutate()}>
        <RefreshCw size={16} aria-hidden="true" />
        {check.isPending ? 'Checking...' : 'Check again'}
      </Button>
    </section>
  );
};

export const Login: FC = () => {
  const { methods, check } = useAuthMethods();
  const flow = useLoginFlow();

  return (
    <main className="login-page">
      <div className="login-brand" ref={readName}>
        <LiveMascot size={96} state={flow.login.isPending ? 'thinking' : 'idle'} />
        <TypedText text={NAME} className="login-name" keepCaret />
      </div>
      {flow.challenge ? (
        <TwoFactorStep
          challenge={flow.challenge}
          onVerified={flow.finishSignIn}
          onBack={() => {
            flow.setChallenge(null);
            flow.login.reset();
          }}
        />
      ) : methods.password ? (
        <PasswordLoginCard methods={methods} flow={flow} />
      ) : (
        <NoPasswordCard onCheck={check} />
      )}
    </main>
  );
};
