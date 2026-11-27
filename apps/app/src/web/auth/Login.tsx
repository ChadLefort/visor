import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type AuthMethods,
  PASSWORD_MAX_LENGTH,
  type Session,
  type TwoFactorChallenge,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '@visor/shared/auth';
import { errorText } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { draftForm, onDraftSubmit } from '@visor/ui/form';
import { PasswordField } from '@visor/ui/PasswordField';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { ArrowRight, Check, Fingerprint, KeyRound } from 'lucide-react';
import { type CSSProperties, type FC, lazy, Suspense, useState, useSyncExternalStore } from 'react';
import { Checkbox, Form, Label, TextField } from 'react-aria-components';

import '@/web/settings/assets/checkbox.css';
import { AUTH_METHODS_KEY, SESSION_KEY } from '@/web/data/query-keys';
import { eyeOf, readAlong } from '@/web/shared/sentinel-eye';
import { TypedText } from '@/web/shared/TypedText';

import {
  getAuthMethods,
  isTwoFactorChallenge,
  signIn,
  startOidcSignIn,
  startPasskeyAuthentication,
  verifyPasskeyAuthentication,
} from './auth-client';
import { frameReturnPath } from './return-path';
import { replaceSession } from './session-cache';
import { TwoFactorStep } from './TwoFactorStep';
import './assets/login.css';

type Credentials = { username: string; password: string };

const DEFAULT_AUTH_METHODS: AuthMethods = { password: true, passkey: false, oidc: null };

const OidcButton = lazy(() =>
  import('./oidc-presets').then((module) => ({ default: module.OidcButton })),
);

const oidcCallbackError = () => {
  if (typeof window === 'undefined') return null;

  return new URLSearchParams(window.location.search).get('oidc') === 'error'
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

  return query.data ?? DEFAULT_AUTH_METHODS;
};

const noopSubscribe = () => () => {};
const webAuthnAvailable = () => typeof PublicKeyCredential === 'function';
const serverWebAuthn = () => false;

const useSupportsWebAuthn = () =>
  useSyncExternalStore(noopSubscribe, webAuthnAvailable, serverWebAuthn);

const runPasskeySignIn = async (rememberMe: boolean) => {
  const [{ startAuthentication }, options] = await Promise.all([
    import('@simplewebauthn/browser'),
    startPasskeyAuthentication(),
  ]);

  const response = await startAuthentication({ optionsJSON: options });

  return verifyPasskeyAuthentication(response, rememberMe);
};

const useAlternativeSignIn = (rememberMe: boolean, onSession: (session: Session) => void) => {
  const client = useQueryClient();

  const passkeyLogin = useMutation({
    mutationFn: () => runPasskeySignIn(rememberMe),
    onSuccess: (session) => {
      client.setQueryData(SESSION_KEY, session);
      onSession(session);
    },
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

  // Sent here from the frame's page: back to it, and only to it.
  const back = frameReturnPath(window.location.search, window.location.origin);

  if (back) window.location.assign(back);
};

const usePasswordLogin = (
  rememberMe: boolean,
  onChallenge: (challenge: TwoFactorChallenge) => void,
  onSession: (session: Session) => void,
  onBeforeSubmit: () => void,
) => {
  const client = useQueryClient();

  const login = useMutation({
    mutationFn: ({ username, password }: Credentials) => signIn(username, password, rememberMe),
    onSuccess: (result) => {
      if (isTwoFactorChallenge(result)) {
        onChallenge(result);

        return;
      }

      client.setQueryData(SESSION_KEY, result);
      onSession(result);
    },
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

// Sentinel reads its name as it types out, like the launch video's end card.
const NAME = 'Visor';

const readName = (brand: HTMLDivElement | null) =>
  brand
    ? readAlong(
        eyeOf(() => brand.querySelector('.sentinel-pupil')),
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
                style={
                  {
                    '--oidc-bg': methods.oidc.color,
                    '--oidc-ink': methods.oidc.ink,
                  } as CSSProperties
                }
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
      <Checkbox
        className="settings-checkbox"
        isSelected={flow.rememberMe}
        onChange={flow.setRememberMe}
      >
        <span className="settings-check-indicator" aria-hidden="true">
          <Check size={14} aria-hidden="true" />
        </span>
        Keep me signed in
      </Checkbox>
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

export const Login: FC = () => {
  const methods = useAuthMethods();
  const flow = useLoginFlow();

  return (
    <main className="login-page">
      <div className="login-brand" ref={readName}>
        <SentinelMark size={96} />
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
      ) : (
        <PasswordLoginCard methods={methods} flow={flow} />
      )}
    </main>
  );
};
