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
import { Input } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { draftForm, onDraftSubmit } from '@visor/ui/forms/form';
import { PasswordField } from '@visor/ui/forms/PasswordField';
import { LiveMascot } from '@visor/ui/marks/LiveMascot';
import { eyeOf, readAlong } from '@visor/ui/marks/mascot-eye';
import { ArrowRight, Check, Fingerprint, KeyRound, RefreshCw } from 'lucide-react';
import { lazy, Suspense, useState, useSyncExternalStore } from 'react';
import type { FC } from 'react';
import {
  Button,
  CheckboxButton,
  CheckboxField,
  Form,
  Label,
  TextField,
} from 'react-aria-components';

import '@visor/ui/controls/assets/checkbox.css';
import { TypedText } from '~/web/shared/TypedText';

import {
  browserOrigin,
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

const AUTH_METHODS_KEY = ['auth', 'methods'] as const;
const PASSWORD_DOCS_URL = docsUrl('install/signing-in/#password-sign-in');

const DEFAULT_AUTH_METHODS: AuthMethods = { password: true, passkey: false, oidc: null };

const OidcButton = lazy(() =>
  import('./oidc-presets').then((module) => ({ default: module.OidcButton })),
);

const oidcCallbackError = () => {
  if (typeof window === 'undefined') return null;

  return new URLSearchParams(window.location.search).get(OIDC_RETURN_PARAM) === 'error'
    ? 'Single sign-on could not be completed. Sign in with your password or try again.'
    : null;
};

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

const noopSubscribe = () => () => {};

const webAuthnAvailable = () =>
  typeof PublicKeyCredential === 'function' && browserOrigin() !== undefined;

const serverWebAuthn = () => false;

const useSupportsWebAuthn = () =>
  useSyncExternalStore(noopSubscribe, webAuthnAvailable, serverWebAuthn);

const useAlternativeSignIn = (rememberMe: boolean, onSession: (session: Session) => void) => {
  const passkeyLogin = useMutation({
    mutationFn: async () => verifyPasskeyAuthentication(await assertPasskey(), rememberMe),
    onSuccess: (session) => onSession(session),
  });

  const oidcLogin = useMutation({
    mutationFn: async () => {
      const back = frameReturnPath(window.location.search, window.location.origin);

      const { url } = await startOidcSignIn({
        rememberMe,
        ...(back ? { returnPath: back } : {}),
      });

      window.location.assign(url);
    },
  });

  return { passkeyLogin, oidcLogin };
};

const completeSignIn = (client: ReturnType<typeof useQueryClient>, session: Session) => {
  void replaceSession(client, session);

  const back = frameReturnPath(window.location.search, window.location.origin);

  if (back) window.location.assign(back);
};

const usePasswordLogin = (
  rememberMe: boolean,
  onChallenge: (challenge: TwoFactorChallenge) => void,
  onSession: (session: Session) => void,
  onBeforeSubmit: () => void,
) => {
  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSession hands the session to replaceSession, which resets the cache.
  const login = useMutation({
    mutationFn: ({ username, password }: Credentials) => signIn(username, password, rememberMe),
    onSuccess: (result) => (isTwoFactorChallenge(result) ? onChallenge(result) : onSession(result)),
  });

  const form = useForm({
    ...draftForm<Credentials>({ username: '', password: '' }, ({ username, password }) =>
      username.trim() && password ? undefined : 'Enter your username and password.',
    ),
    onSubmit: ({ value, formApi }) => {
      onBeforeSubmit();

      return login.mutateAsync(value).finally(() => formApi.setFieldValue('password', ''));
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return { login, form, canSubmit };
};

const useLoginFlow = () => {
  const client = useQueryClient();
  const [rememberMe, setRememberMe] = useState(true);
  const [challenge, setChallenge] = useState<TwoFactorChallenge | null>(null);
  const [callbackError] = useState(oidcCallbackError);

  const finishSignIn = (session: Session) => completeSignIn(client, session);
  const { passkeyLogin, oidcLogin } = useAlternativeSignIn(rememberMe, finishSignIn);

  const { login, form, canSubmit } = usePasswordLogin(
    rememberMe,
    setChallenge,
    finishSignIn,
    () => {
      passkeyLogin.reset();
      oidcLogin.reset();
    },
  );

  const startPasskey = () => {
    login.reset();
    oidcLogin.reset();
    passkeyLogin.mutate();
  };

  const startOidc = () => {
    login.reset();
    passkeyLogin.reset();
    oidcLogin.mutate();
  };

  return {
    form,
    login,
    passkeyLogin,
    oidcLogin,
    rememberMe,
    setRememberMe,
    challenge,
    setChallenge,
    finishSignIn,
    startPasskey,
    startOidc,
    canSubmit,
    error: login.error ?? passkeyLogin.error ?? oidcLogin.error,
    callbackError,
    busy: login.isPending || passkeyLogin.isPending || oidcLogin.isPending,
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
  busy: boolean;
  passkeyPending: boolean;
  oidcPending: boolean;
  onPasskey: () => void;
  onOidc: () => void;
};

const AlternativeMethods: FC<AlternativeMethodsProps> = ({
  methods,
  busy,
  passkeyPending,
  oidcPending,
  onPasskey,
  onOidc,
}) => {
  const showPasskey = useSupportsWebAuthn() && methods.passkey;
  const showOidc = methods.oidc !== null;

  if (!showPasskey && !showOidc) return null;

  return (
    <>
      <div className="login-divider" role="separator">
        <span>or</span>
      </div>
      <div className="login-alternatives">
        {methods.oidc && (
          <Suspense
            fallback={
              <Button
                className="button login-oidc-button"
                style={cssVars({
                  '--oidc-bg': methods.oidc.color,
                  '--oidc-ink': methods.oidc.ink,
                })}
                isDisabled
              >
                Sign in with {methods.oidc.displayName}
              </Button>
            }
          >
            <OidcButton
              method={methods.oidc}
              pending={oidcPending}
              disabled={busy}
              onPress={onOidc}
            />
          </Suspense>
        )}
        {showPasskey && (
          <Button className="button" isDisabled={busy} onPress={onPasskey}>
            <Fingerprint size={18} aria-hidden="true" />
            {passkeyPending ? 'Waiting for passkey...' : 'Sign in with passkey'}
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
  const { form, login, passkeyLogin, oidcLogin } = flow;

  return (
    <Form className="login-card" onSubmit={onDraftSubmit(form)}>
      <header className="login-header">
        <KeyRound size={24} aria-hidden="true" />
        <h1>Sign in</h1>
      </header>
      <CredentialsFields form={form} />
      <CheckboxField isSelected={flow.rememberMe} onChange={flow.setRememberMe}>
        <CheckboxButton className="checkbox">
          <span className="checkbox-indicator" aria-hidden="true">
            <Check size={14} aria-hidden="true" />
          </span>
          Keep me signed in
        </CheckboxButton>
      </CheckboxField>
      {flow.error ? (
        <ErrorNotice>{errorText(flow.error)}</ErrorNotice>
      ) : (
        flow.callbackError && <ErrorNotice>{flow.callbackError}</ErrorNotice>
      )}
      <Button
        type="submit"
        className="button button-primary"
        isDisabled={!flow.canSubmit || flow.busy}
      >
        {login.isPending ? 'Signing in...' : 'Sign in'}
        <ArrowRight size={19} aria-hidden="true" />
      </Button>
      <AlternativeMethods
        methods={methods}
        busy={flow.busy}
        passkeyPending={passkeyLogin.isPending}
        oidcPending={oidcLogin.isPending}
        onPasskey={flow.startPasskey}
        onOidc={flow.startOidc}
      />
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
        <LiveMascot size={96} state={flow.busy ? 'thinking' : 'idle'} />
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
