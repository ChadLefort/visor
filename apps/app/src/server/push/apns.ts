import { getLogger } from '@logtape/logtape';
import {
  APNS_RELAY_PUSH_PATH,
  type ApnsEnvironment,
  ApnsRelayResponseSchema,
} from '@visor/shared/push';

import type { PushResult } from './web-push';

/** What one push says: an alert, or a Live Activity's update, end or start. */
export type ApnsMessage = {
  type: 'alert' | 'liveactivity';
  payload: unknown;
  /** A newer push with the same id replaces this one on the phone. */
  collapseId?: string;
};

type Device = { token: string; environment: ApnsEnvironment };

const logger = getLogger(['visor', 'push', 'apns']);

const REQUEST_TIMEOUT_MS = 10_000;

const resultOf = ({ status, reason }: { status: number; reason?: string }): PushResult => {
  if (status === 200) return 'sent';

  // The app was removed, or the token belongs to another environment.
  if (status === 410 || reason === 'BadDeviceToken') return 'gone';

  return 'failed';
};

// Apple's status and reason say what to fix; the device token and payload stay out of the log.
const logRefusal = (type: ApnsMessage['type'], response: { status: number; reason?: string }) => {
  if (response.status !== 200)
    logger.warning('APNs refused a {type} push: {status} {reason}', {
      type,
      status: response.status,
      reason: response.reason ?? '',
    });
};

/**
 * Sends APNs alerts and Live Activities through Visor's stateless Cloudflare Worker push relay.
 */
export const createApnsRelaySender = (relayUrl: string, send: typeof fetch = fetch) => {
  const endpoint = `${relayUrl.replace(/\/+$/, '')}${APNS_RELAY_PUSH_PATH}`;

  return {
    send: async (device: Device, message: ApnsMessage): Promise<PushResult> => {
      try {
        const response = await send(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: device.token,
            environment: device.environment,
            type: message.type,
            payload: message.payload,
            ...(message.collapseId ? { collapseId: message.collapseId } : {}),
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        const parsed = ApnsRelayResponseSchema.safeParse(await response.json().catch(() => null));

        if (!response.ok || !parsed.success) {
          logger.warning('The APNs relay refused a {type} push: {status}', {
            type: message.type,
            status: response.status,
          });

          return 'failed';
        }

        logRefusal(message.type, parsed.data);

        return resultOf(parsed.data);
      } catch {
        logger.warning('A {type} push could not reach the APNs relay.', { type: message.type });

        return 'failed';
      }
    },
  };
};
