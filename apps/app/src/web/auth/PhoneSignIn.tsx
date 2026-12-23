import { useMutation } from '@tanstack/react-query';
import type { MobileSignInMethod } from '@visor/shared/auth/auth';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { LiveMascot } from '@visor/ui/marks/LiveMascot';
import { Fingerprint, KeyRound, Laptop, Smartphone } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { approveMobileSso, verifyPhonePasskey } from './auth-client';
import { assertPasskey } from './passkey-assertion';
import './assets/login.css';

type PhoneSignInProps = {
  codeChallenge?: string;
  callback?: string;
  method?: MobileSignInMethod;
};

const PRESS_LABELS = {
  passkey: { idle: 'Sign in with passkey', pending: 'Waiting for passkey...' },
  oidc: { idle: 'Continue with single sign-on', pending: 'Opening single sign-on...' },
};

export const PhoneSignIn: FC<PhoneSignInProps> = ({
  codeChallenge,
  callback,
  method = 'passkey',
}) => {
  const device = callback ? 'Mac' : 'iPhone';
  const valid = codeChallenge && (method === 'passkey' || callback);
  const labels = PRESS_LABELS[method];

  const signIn = useMutation({
    mutationFn: async (challenge: string) => {
      const { url } =
        method === 'oidc' && callback
          ? await approveMobileSso(challenge, callback)
          : await verifyPhonePasskey(await assertPasskey(), challenge, callback);

      window.location.assign(url);
    },
  });

  return (
    <main className="login-page">
      <div className="login-brand">
        <LiveMascot size={96} state={signIn.isPending ? 'thinking' : 'idle'} />
      </div>
      <section className="login-card" aria-labelledby="phone-sign-in-title">
        <header className="login-header">
          {callback ? (
            <Laptop size={24} aria-hidden="true" />
          ) : (
            <Smartphone size={24} aria-hidden="true" />
          )}
          <h1 id="phone-sign-in-title">Sign in on your {device}</h1>
        </header>
        <p>
          {method === 'oidc'
            ? `This signs the Visor app on your ${device} in through your single sign-on provider.`
            : `This signs the Visor app on your ${device} in with a passkey saved for this Visor.`}
        </p>
        {callback && (
          <p>
            A program on this computer listening on port {new URL(callback).port} asked for this.
            Continue only if you just chose to sign in from the Visor app.
          </p>
        )}
        {!valid && (
          <ErrorNotice>This sign-in link isn't valid. Start again in the Visor app.</ErrorNotice>
        )}
        {signIn.error && <ErrorNotice>{errorText(signIn.error)}</ErrorNotice>}
        {/* oxlint-disable-next-line visor/comments -- Safari asks for a passkey only after a tap */}
        {/* Safari asks for a passkey only after a tap, and a loopback app needs the owner's
            approval, so the page doesn't start on its own. */}
        {valid && (
          <Button
            className="button button-primary"
            isDisabled={signIn.isPending || signIn.isSuccess}
            onPress={() => signIn.mutate(codeChallenge)}
          >
            {method === 'oidc' ? (
              <KeyRound size={18} aria-hidden="true" />
            ) : (
              <Fingerprint size={18} aria-hidden="true" />
            )}
            {signIn.isPending ? labels.pending : labels.idle}
          </Button>
        )}
      </section>
    </main>
  );
};
