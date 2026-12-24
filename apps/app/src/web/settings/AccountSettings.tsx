import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { Session } from '@visor/shared/auth/auth';
import { LogOut } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import {
  getAuthenticationMetadata,
  requestPasswordChange,
  revokeLocalTrust,
  setOwnerPassword,
} from '~/web/auth/auth-client';
import { useSignOut } from '~/web/auth/useSignOut';
import { SESSION_KEY } from '~/web/data/query-keys';
import { keepSubscribed } from '~/web/notifications/push-subscription';
import { Avatar } from '~/web/profile/Avatar';
import { ProfileFields } from '~/web/profile/ProfileFields';
import { RerunSetup } from '~/web/settings/RerunSetup';

import { AUTHENTICATION_KEY } from './authentication/authentication';
import { AuthenticationSettings } from './authentication/AuthenticationSettings';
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
    } catch (error) {
      await client.invalidateQueries({ queryKey: SESSION_KEY });
      await client.invalidateQueries({ queryKey: AUTHENTICATION_KEY });
      throw error;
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
  const oidcReturn = useSearch({ strict: false, select: (search) => search.oidc });
  const navigate = useNavigate();

  const clearOidcReturn = () => {
    void navigate({
      to: '.',
      search: (previous) => ({ ...previous, oidc: undefined }),
      replace: true,
    });
  };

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
          updateAuthentication(async () => {
            await requestPasswordChange(current, password);
            void keepSubscribed();
          })
        }
        onRevokeLocalTrust={() => updateAuthentication(revokeLocalTrust)}
      />
    </>
  );
};
