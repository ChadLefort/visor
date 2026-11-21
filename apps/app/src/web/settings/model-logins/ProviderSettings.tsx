import { Loading } from '@visor/ui/ui';
import type { FC } from 'react';

import { QueryErrorNotice } from '@/web/shared/QueryErrorNotice';

import { useModelLogins } from './api';
import { ProviderList } from './ProviderList';
import { LoginPanel } from './ProviderLogin';
import '@/web/shared/assets/setup-controls.css';

/** Every provider Visor can read usage for, to sign in to or out of. Usage itself lives on the Usage page. */
export const ProviderSettings: FC = () => {
  const logins = useModelLogins();
  const login = logins.data?.login;
  const providers = logins.data?.providers ?? [];
  const name = providers.find((provider) => provider.id === login?.provider)?.name;

  return (
    <fieldset className="settings-section" data-setting-id="models.providers">
      <legend>Providers</legend>
      <p className="settings-section-description">
        The model providers Visor can show usage for. Sign-ins and keys live in Pi, so a sign-in
        made in Pi's terminal app shows here too.
      </p>
      {logins.error && <QueryErrorNotice query={logins} />}
      {logins.isPending ? (
        <Loading label="Checking model sign-ins" rows={3} />
      ) : (
        <ProviderList providers={providers} waiting={login?.status === 'waiting'} />
      )}
      {login && <LoginPanel login={login} name={name ?? login.provider} />}
    </fieldset>
  );
};
