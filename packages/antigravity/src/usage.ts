import type { CredentialStore } from '@earendil-works/pi-ai';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';
import { AntigravityAcpError } from 'pi-antigravity-acp-provider/src/acp/errors.ts';
import { PROVIDER_ID } from 'pi-antigravity-acp-provider/src/models.ts';
import { MANAGED_AUTH_MARKER } from 'pi-antigravity-acp-provider/src/runtime.ts';

import { antigravityRuntime } from './provider';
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

// The server answers `/usage` itself, without spending quota.
const readAntigravityQuota = (signal: AbortSignal) =>
  antigravityRuntime.quota(MANAGED_AUTH_MARKER, signal);

const isSignInError = (error: unknown) =>
  error instanceof AntigravityAcpError && error.code === 'auth';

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
