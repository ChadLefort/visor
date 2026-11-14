import type { Session } from '@visor/shared/auth';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { StartupLoading } from '@visor/ui/ui';
import { Terminal } from 'lucide-react';
import { type FC, type ReactNode, Suspense } from 'react';

import { useSession } from '@/web/auth/queries';

import { SignIn } from './sign-in';
import './assets/login.css';

type AuthGateProps = { children: (session: Session) => ReactNode };

export const AuthGate: FC<AuthGateProps> = ({ children }) => {
  const session = useSession();

  if (session.isPending) return <StartupLoading label="Connecting to Visor" />;

  // A failed check after signing in is the network or a restarting backend, not a sign-out, so the
  // app stays up and its streams keep reconnecting.
  if (session.error && !session.data) {
    return (
      <main className="connection-error">
        <Terminal size={32} />
        <h1>Connection failed</h1>
        <ErrorNotice
          retry={() => {
            void session.refetch();
          }}
        >
          {errorText(session.error)}
        </ErrorNotice>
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
