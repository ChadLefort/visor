import { RELAY_CREDENTIAL, relayCredentialIssuedAt } from '@visor/shared/notifications/push';
import type { ApnsRelayRequest } from '@visor/shared/notifications/push';

import type { ApnsDevice } from './config';

const ASK_AGAIN_MS = 24 * 60 * 60_000;

export const createRenewals = () => {
  const asked = new Map<string, { credential: string; at: number }>();

  return {
    due: (phones: ApnsDevice[], now: number) =>
      phones.filter((phone) => {
        const age = now / 1000 - relayCredentialIssuedAt(phone.relayCredential);
        const last = asked.get(phone.token);

        return (
          !phone.credentialRefused &&
          age >= RELAY_CREDENTIAL.renewAfterS &&
          !(last?.credential === phone.relayCredential && now - last.at < ASK_AGAIN_MS)
        );
      }),
    asked: (phone: ApnsDevice, now: number) => {
      asked.set(phone.token, { credential: phone.relayCredential, at: now });
    },
  };
};

export const renewalRequest = (phone: ApnsDevice): ApnsRelayRequest => ({
  type: 'background',
  token: phone.token,
  environment: phone.environment,
  credential: phone.relayCredential,
});
