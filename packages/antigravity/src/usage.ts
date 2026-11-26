import type { CredentialStore } from '@earendil-works/pi-ai';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';
import { PROVIDER_ID } from 'pi-antigravity-acp-provider/src/models.ts';

import { loadAntigravityBackend } from './provider';
import { quotaAccount } from './quota';

const ANTIGRAVITY = PROVIDER_ID;

export const hasAntigravityLogin = async (store: Pick<CredentialStore, 'list'>) => {
  try {
    return (await store.list()).some(
      ({ providerId, type }) => providerId === ANTIGRAVITY && type === 'oauth',
    );
  } catch {
    // Credentials that can't be read leave Antigravity unread, as if not signed in.
    return false;
  }
};

export const readAntigravityUsage = async (
  store: Pick<CredentialStore, 'list'>,
  signal: AbortSignal,
): Promise<ProviderUsageAccount | null> => {
  if (!(await hasAntigravityLogin(store))) return null;

  const { runtime, managedAuthMarker, isAuthError } = await loadAntigravityBackend();

  try {
    // The server answers `/usage` itself, without spending quota.
    return quotaAccount(await runtime.quota(managedAuthMarker, signal), new Date());
  } catch (error) {
    if (!isAuthError(error)) throw error;

    return {
      ...quotaAccount({ at: Date.now(), groups: [] }, new Date()),
      status: 'error',
      errorCode: 'SIGN_IN_REQUIRED',
    };
  }
};
