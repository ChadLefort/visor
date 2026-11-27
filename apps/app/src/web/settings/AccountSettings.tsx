import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import type { Session } from '@visor/shared/auth';
import { Button } from '@visor/ui/controls';
import { LogOut } from 'lucide-react';
import { type FC, useSyncExternalStore } from 'react';

import {
  getAuthenticationMetadata,
  requestPasswordChange,
  revokeLocalTrust,
  setOwnerPassword,
} from '@/web/auth/auth-client';
import { useSignOut } from '@/web/auth/useSignOut';
import { AUTHENTICATION_KEY, SESSION_KEY } from '@/web/data/query-keys';
import { Avatar } from '@/web/profile/Avatar';
import { ProfileFields } from '@/web/profile/ProfileFields';
import { RerunSetup } from '@/web/settings/RerunSetup';

import { AuthenticationSettings } from './authentication/AuthenticationSettings';
import type { OidcReturnState } from './routes';
import type { SectionProps } from './sections';

const useAuthenticationMetadata = (session: Session) => {
  const client = useQueryClient();

  const authentication = useQuery({
    queryKey: [...AUTHENTICATION_KEY, session.owner?.id],
    queryFn: getAuthenticationMetadata,
    enabled: session.authenticated,
    retry: false,
  });

  const updateAuthentication = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (cause) {
      await client.invalidateQueries({ queryKey: SESSION_KEY });
      await client.invalidateQueries({ queryKey: AUTHENTICATION_KEY });
      throw cause;
    }

    await client.invalidateQueries({ queryKey: SESSION_KEY });
    await client.invalidateQueries({ queryKey: AUTHENTICATION_KEY });
  };

  const refreshMetadata = async () => {
    const result = await authentication.refetch();

    if (result.error || !result.data) throw new Error('Sign-in details are unavailable.');

    return result.data;
  };

  return {
    metadata: authentication.data,
    reading: authentication.isPending && session.authenticated,
    refreshMetadata,
    updateAuthentication,
  };
};

type OwnerProps = { session: Session; saving: boolean };

const Owner: FC<OwnerProps> = ({ session, saving }) => {
  const logout = useSignOut();

  return (
    <>
      <div className="settings-owner" aria-label="Owner">
        <Avatar />
        {session.owner ? (
          <span className="settings-owner-name">
            <strong>{session.owner.name}</strong>
            <span>@{session.owner.username}</span>
          </span>
        ) : (
          <span className="settings-owner-name">Owner information unavailable</span>
        )}
        {session.authenticated && session.requiresAuth && (
          <Button
            className="button"
            onPress={() => logout.mutate()}
            isDisabled={logout.isPending || saving}
          >
            <LogOut size={16} />
            {logout.isPending ? 'Signing out...' : 'Sign out'}
          </Button>
        )}
      </div>
    </>
  );
};

const useOidcReturnSearch = () => {
  // Optional router lookup keeps direct unit probes of AccountSettings outside RouterProvider safe.
  const router = useRouter({ warn: false });

  const read = () =>
    (router?.state.location.search as { oidc?: OidcReturnState } | undefined)?.oidc;

  const oidcReturn = useSyncExternalStore(
    (listener) => (router ? router.subscribe('onResolved', listener) : () => {}),
    read,
    read,
  );

  const clearOidcReturn = router
    ? () => {
        void router.navigate({
          to: '.',
          search: (previous) => ({ ...previous, oidc: undefined }),
          replace: true,
        });
      }
    : undefined;

  return { oidcReturn, clearOidcReturn };
};

export const AccountSettings: FC<SectionProps> = ({ session, snapshot, unsaved, disabled }) => {
  const { metadata, reading, refreshMetadata, updateAuthentication } =
    useAuthenticationMetadata(session);

  const { oidcReturn, clearOidcReturn } = useOidcReturnSearch();
  const disallow = session.owner ? [session.owner.username, session.owner.name] : undefined;

  return (
    <>
      <Owner session={session} saving={disabled} />
      <fieldset className="settings-section">
        <legend>Profile</legend>
        <ProfileFields />
      </fieldset>
      <RerunSetup snapshot={snapshot} unsaved={unsaved} />
      <AuthenticationSettings
        key={session.owner?.id}
        metadata={metadata}
        reading={reading}
        disallow={disallow}
        oidcReturn={oidcReturn}
        onClearOidcReturn={clearOidcReturn}
        onRefreshMetadata={refreshMetadata}
        onSetPassword={(password) => updateAuthentication(() => setOwnerPassword(password))}
        onChangePassword={(current, password) =>
          updateAuthentication(() => requestPasswordChange(current, password))
        }
        onRevokeLocalTrust={() => updateAuthentication(revokeLocalTrust)}
      />
    </>
  );
};
