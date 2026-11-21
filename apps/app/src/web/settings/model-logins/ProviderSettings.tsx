import { useQuery } from '@tanstack/react-query';
import { formatUsageAmount, type ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { Loading } from '@visor/ui/ui';
import type { FC } from 'react';

import { formatPercent, windowLabel } from '@/web/runs/statusline/account-limit-format';
import { usageMeters } from '@/web/runs/statusline/usage-warning';
import { QueryErrorNotice } from '@/web/shared/QueryErrorNotice';
import { usageQuery } from '@/web/usage/usage-query';

import { useModelLogins } from './api';
import { ProviderList } from './ProviderList';
import { LoginPanel } from './ProviderLogin';
import '@/web/shared/assets/setup-controls.css';

// An account's usage in a few words: the window a ring would show, or else its first balance.
const glance = (usage: ProviderUsageSnapshot) => {
  const { primary } = usageMeters(usage);

  if (primary) return `${windowLabel(primary.label)} ${formatPercent(primary.percentage)}% used`;

  const reading = usage.account?.status === 'success' ? usage.account.readings?.[0] : undefined;

  if (reading)
    return `${reading.label} ${formatUsageAmount(reading.value, reading.unit, reading.currency)}`;

  return usage.account?.errorCode === 'SIGN_IN_REQUIRED'
    ? 'Sign in again to read usage'
    : undefined;
};

const useUsageGlance = () => {
  const usage = useQuery(usageQuery);

  return new Map(
    (usage.data ?? []).flatMap((item) => {
      const text = item.providerId ? glance(item) : undefined;

      return item.providerId && text ? [[item.providerId, text] as const] : [];
    }),
  );
};

/** Every provider Visor can read usage for, to sign in to or out of, with its usage at a glance. */
export const ProviderSettings: FC = () => {
  const logins = useModelLogins();
  const usage = useUsageGlance();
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
        <ProviderList providers={providers} waiting={login?.status === 'waiting'} usage={usage} />
      )}
      {login && <LoginPanel login={login} name={name ?? login.provider} />}
    </fieldset>
  );
};
