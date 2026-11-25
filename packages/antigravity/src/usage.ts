import type { CredentialStore } from '@earendil-works/pi-ai';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';
import { AntigravityAcpError } from 'pi-antigravity-acp-provider/src/acp/errors.ts';
import { PROVIDER_ID } from 'pi-antigravity-acp-provider/src/models.ts';
import { MANAGED_AUTH_MARKER } from 'pi-antigravity-acp-provider/src/runtime.ts';

import { antigravityRuntime } from './provider';
import { quotaAccount } from './quota';

/** The provider's id in Pi, which its sign-in is saved under. */
export const ANTIGRAVITY = PROVIDER_ID;

/** Whether the owner signed in to Antigravity, which is the only reason to start its server. */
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

/**
 * Antigravity's quota, read by its server's own `/usage`, which spends no quota. Throws an
 * AntigravityAcpError with the code `auth` when the sign-in no longer works.
 */
export const readAntigravityQuota = (signal: AbortSignal) =>
  antigravityRuntime.quota(MANAGED_AUTH_MARKER, signal);

export const isSignInError = (error: unknown) =>
  error instanceof AntigravityAcpError && error.code === 'auth';

/** Antigravity's limits as the account Visor shows, or null when the owner hasn't signed in. */
export const readAntigravityUsage = async (
  store: Pick<CredentialStore, 'list'>,
  signal: AbortSignal,
): Promise<ProviderUsageAccount | null> => {
  if (!(await hasAntigravityLogin(store))) return null;

  try {
    return quotaAccount(await readAntigravityQuota(signal), new Date());
  } catch (error) {
    if (!isSignInError(error)) throw error;

    return {
      ...quotaAccount({ at: Date.now(), groups: [] }, new Date()),
      status: 'error',
      errorCode: 'SIGN_IN_REQUIRED',
    };
  }
};
