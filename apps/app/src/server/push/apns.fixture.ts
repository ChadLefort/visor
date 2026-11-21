import { generateKeyPairSync } from 'node:crypto';

import type { ApnsKey } from '@visor/shared/push';

import type { ApnsRequest, ApnsResponse, ApnsTransport } from './apns';

/** A fresh P-256 key in the form Apple's .p8 files hold, with made-up ids. */
export const testApnsKey = (): ApnsKey & { publicKey: string } => {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

  return {
    key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    keyId: 'ABC123DEFG',
    teamId: 'TEAM123456',
    topic: 'dev.visor.app',
  };
};

/** APNs with no network: it keeps each request and answers what the test says. */
export const fakeApns = () => {
  const requests: (ApnsRequest & { payload: unknown })[] = [];
  let answer: (request: ApnsRequest) => ApnsResponse = () => ({ status: 200 });
  let closed = false;

  const transport: ApnsTransport = {
    send: async (request) => {
      requests.push({ ...request, payload: JSON.parse(request.body) });

      return answer(request);
    },
    close: () => {
      closed = true;
    },
  };

  return {
    transport,
    requests,
    answer: (next: (request: ApnsRequest) => ApnsResponse) => {
      answer = next;
    },
    closed: () => closed,
  };
};
