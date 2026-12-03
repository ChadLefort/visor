import type { Session } from '@visor/shared/auth/auth';
import { StartupLoading } from '@visor/ui/feedback/ui';
import { Terminal } from 'lucide-react';
import { Suspense } from 'react';
import type { FC, ReactNode } from 'react';

import { useSession } from '~/web/auth/queries';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { SignIn } from './sign-in';
import './assets/login.css';

type AuthGateProps = {
  children: (session: Session) => ReactNode;
  pending?: ReactNode;
};

export const AuthGate: FC<AuthGateProps> = ({ children, pending }) => {
  const session = useSession();

  if (session.isPending) return pending ?? <StartupLoading label="Connecting to Visor" />;

  // A failed check after signing in is the network or a restarting backend, not a sign-out, so the
  // app stays up and its streams keep reconnecting.
  if (session.error && !session.data) {
    return (
      <main className="connection-error">
        <Terminal size={32} />
        <h1>Connection failed</h1>
        <QueryErrorNotice query={session} />
      </main>
    );
  }

  if (!session.data.authenticated && session.data.requiresAuth) {
    return (
      <Suspense fallback={<StartupLoading label="Connecting to Visor" />}>
        <SignIn />
      </Suspense>
    );
  }

  return children(session.data);
};
