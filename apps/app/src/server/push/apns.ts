import { getLogger } from '@logtape/logtape';
import { APNS_RELAY_PUSH_PATH, ApnsRelayResponseSchema } from '@visor/shared/notifications/push';
import type { ApnsRelayRequest } from '@visor/shared/notifications/push';

import { unreachableReason } from '~/server/link/peer-call';

export type ApnsResult = 'sent' | 'gone' | 'failed' | 'refused' | 'unreachable';

const logger = getLogger(['visor', 'push', 'apns']);

const REQUEST_TIMEOUT_MS = 10_000;

const failureOf = (status: number): ApnsResult =>
  status === 429 || status >= 500 ? 'unreachable' : 'failed';

const resultOf = ({ status, reason }: { status: number; reason?: string }): ApnsResult => {
  if (status === 200) return 'sent';

  // The app was removed, or the token belongs to another environment.
  if (status === 410 || reason === 'BadDeviceToken') return 'gone';

  if (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken') return 'unreachable';

  return failureOf(status);
};

// Apple's status and reason say what to fix; the device token and payload stay out of the log.
const logRefusal = (
  type: ApnsRelayRequest['type'],
  response: { status: number; reason?: string },
) => {
  if (response.status !== 200) {
    logger.warning('APNs refused a {type} push: {status} {reason}', {
      type,
      status: response.status,
      reason: response.reason ?? '',
    });
  }
};

/**
 * Sends APNs alerts and Live Activities through Visor's stateless Cloudflare Worker push relay. A
 * token Apple keeps in the other environment, as for a Release build signed with a Development
 * profile, the relay tries there too, so each push names the environment the phone registered with,
 * which its credential is for.
 */
export const createApnsRelaySender = (relayUrl: string, send: typeof fetch = fetch) => {
  const endpoint = `${relayUrl.replace(/\/+$/, '')}${APNS_RELAY_PUSH_PATH}`;

  const post = async (body: ApnsRelayRequest): Promise<ApnsResult> => {
    try {
      const response = await send(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const parsed = ApnsRelayResponseSchema.safeParse(await response.json().catch(() => null));

      if (!response.ok || !parsed.success) {
        logger.warning('The APNs relay refused a {type} push: {status}', {
          type: body.type,
          status: response.status,
        });

        // The relay answers 401 only for a credential it didn't give for this token.
        return response.status === 401 ? 'refused' : failureOf(response.status);
      }

      logRefusal(body.type, parsed.data);

      return resultOf(parsed.data);
    } catch (error) {
      logger.warning('A {type} push could not reach the APNs relay: {reason}', {
        type: body.type,
        reason: unreachableReason(error),
      });

      return 'unreachable';
    }
  };

  return { send: post };
};
