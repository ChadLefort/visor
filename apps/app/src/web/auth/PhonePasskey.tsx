import { useMutation } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { Fingerprint, Smartphone } from 'lucide-react';
import type { FC } from 'react';

import { verifyPhonePasskey } from './auth-client';
import { assertPasskey } from './passkey-assertion';
import './assets/login.css';

type PhonePasskeyProps = {
  codeChallenge?: string;
};

export const PhonePasskey: FC<PhonePasskeyProps> = ({ codeChallenge }) => {
  const signIn = useMutation({
    mutationFn: async (challenge: string) => {
      const { url } = await verifyPhonePasskey(await assertPasskey(), challenge);

      window.location.assign(url);
    },
  });

  return (
    <main className="login-page">
      <div className="login-brand">
        <MascotMark size={96} />
      </div>
      <section className="login-card" aria-labelledby="phone-passkey-title">
        <header className="login-header">
          <Smartphone size={24} aria-hidden="true" />
          <h1 id="phone-passkey-title">Sign in on your iPhone</h1>
        </header>
        <p>This signs the Visor app on your iPhone in with a passkey saved for this Visor.</p>
        {!codeChallenge && (
          <ErrorNotice>This sign-in link isn't valid. Start again in the Visor app.</ErrorNotice>
        )}
        {signIn.error && <ErrorNotice>{errorText(signIn.error)}</ErrorNotice>}
        {/* oxlint-disable-next-line visor/comments */}
        {/* Safari asks for a passkey only after a tap, so the page doesn't start on its own. */}
        {codeChallenge && (
          <Button
            className="button button-primary"
            isDisabled={signIn.isPending || signIn.isSuccess}
            onPress={() => signIn.mutate(codeChallenge)}
          >
            <Fingerprint size={18} aria-hidden="true" />
            {signIn.isPending ? 'Waiting for passkey...' : 'Sign in with passkey'}
          </Button>
        )}
      </section>
    </main>
  );
};
