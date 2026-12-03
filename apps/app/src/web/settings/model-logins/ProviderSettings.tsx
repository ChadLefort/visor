import { useQuery } from '@tanstack/react-query';
import { Loading } from '@visor/ui/feedback/ui';
import type { FC } from 'react';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { usageQuery } from '~/web/usage/usage-query';

import { useModelLogins } from './api';
import { ProviderPicker } from './ProviderPicker';

const useAccounts = () => {
  const usage = useQuery(usageQuery);

  return new Map(
    (usage.data ?? []).flatMap(({ providerId, account }) =>
      providerId && account?.accountName ? [[providerId, account.accountName] as const] : [],
    ),
  );
};

export const ProviderSettings: FC = () => {
  const logins = useModelLogins();
  const accounts = useAccounts();

  return (
    <div className="provider-settings" data-setting-id="models.providers">
      {logins.error && <QueryErrorNotice query={logins} />}
      {logins.isPending ? (
        <Loading label="Checking model sign-ins" rows={3} />
      ) : (
        <ProviderPicker
          providers={logins.data?.providers ?? []}
          login={logins.data?.login}
          accounts={accounts}
        />
      )}
    </div>
  );
};
