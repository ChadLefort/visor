import { getLogger } from '@logtape/logtape';
import { APNS_ALERT_LIFETIME_S } from '@visor/shared/notifications/push';
import type { ApnsBackgroundContent } from '@visor/shared/notifications/push';

import type { ApnsResult } from './apns';
import { alertRequest } from './apns-alerts';
import type { Alert } from './apns-alerts';
import type { ApnsDevice, PushConfig } from './config';
import { clearedBatches, sealBackground } from './envelope';
import { renewalRequest } from './renewal';
import { apnsRelayOf, save } from './state';
import type { PushState } from './state';

const logger = getLogger(['visor', 'push', 'phones']);

export const withoutPhones = (config: PushConfig, gone: ReadonlySet<string>): PushConfig => ({
  ...config,
  apnsDevices: config.apnsDevices.filter(({ token }) => !gone.has(token)),
  activities: config.activities.filter(({ device }) => !gone.has(device)),
  activityStarts: config.activityStarts.filter(({ device }) => !gone.has(device)),
});

export type CredentialVerdict = { credential: string; refused: boolean };

const judged = (phone: ApnsDevice, verdict: CredentialVerdict | undefined): ApnsDevice => {
  if (verdict?.credential !== phone.relayCredential) return phone;

  if (verdict.refused) {
    return phone.credentialRefused ? phone : { ...phone, credentialRefused: true };
  }

  if (!phone.credentialRefused) return phone;

  const { credentialRefused: _cleared, ...accepted } = phone;

  return accepted;
};

// What the relay said of each phone's credential, by its token: a refusal marks it so the phone
// attests again, and a delivery clears a mark, as after a wrong secret is deployed and then put
// back. A credential the phone has replaced since the push went out stays as it is.
export const noteCredentials = async (
  state: PushState,
  verdicts: ReadonlyMap<string, CredentialVerdict>,
) => {
  if (!verdicts.size) return;

  const phones = state.config.apnsDevices.map((phone) => judged(phone, verdicts.get(phone.token)));

  if (phones.every((phone, index) => phone === state.config.apnsDevices[index])) return;

  await save(state, { ...state.config, apnsDevices: phones });
};

const badgeNow = async ({ options }: PushState) => {
  try {
    const needs = await options.needs();

    return !needs.loading ? needs.rows.length : undefined;
  } catch (error) {
    logger.debug('The app icon badge could not read Needs you: {error}', { error });

    return undefined;
  }
};

export const sendToPhones = async (state: PushState, alert: Alert) => {
  const relay = apnsRelayOf(state);
  const phones = state.config.apnsDevices;

  if (!relay || !phones.length) return;

  const badge = await badgeNow(state);
  const counted = badge === undefined ? alert : { ...alert, content: { ...alert.content, badge } };
  const now = Date.now();

  const results = await Promise.all(
    phones.map((phone) => relay.send(alertRequest(counted, phone, now))),
  );

  state.badge = badge ?? state.badge;
  await settlePhones(state, phones, results);
};

const settlePhones = async (state: PushState, phones: ApnsDevice[], results: ApnsResult[]) => {
  const gone = new Set(
    phones.flatMap((phone, index) => (results[index] === 'gone' ? [phone.token] : [])),
  );

  if (gone.size) await save(state, withoutPhones(state.config, gone));

  await noteCredentials(
    state,
    new Map(
      phones.flatMap((phone, index) => {
        const result = results[index];

        return result === 'refused' || result === 'sent'
          ? [[phone.token, { credential: phone.relayCredential, refused: result === 'refused' }]]
          : [];
      }),
    ),
  );
};

export const askToRenew = async (state: PushState, now: number) => {
  const relay = apnsRelayOf(state);
  const phones = relay ? state.renewals.due(state.config.apnsDevices, now) : [];

  if (!relay || !phones.length) return;

  logger.info('Asking {phones} phones to renew their relay credential.', { phones: phones.length });

  for (const phone of phones) state.renewals.asked(phone, now);

  await settlePhones(
    state,
    phones,
    await Promise.all(phones.map((phone) => relay.send(renewalRequest(phone)))),
  );
};

// oxlint-disable-next-line visor/comments -- iOS throttles silent pushes
// iOS may hold silent pushes back, so the app also asks what was cleared as it comes to the front.
const quietPhones = async (
  state: PushState,
  batches: Omit<ApnsBackgroundContent, 'exp'>[],
  to: (phone: ApnsDevice) => boolean,
) => {
  const relay = apnsRelayOf(state);
  const phones = state.config.apnsDevices.filter(to);

  if (!relay || !phones.length) return;

  const exp = Math.floor(Date.now() / 1000) + APNS_ALERT_LIFETIME_S;

  const results = await Promise.all(
    phones.map(async (phone) => {
      const sent = await Promise.all(
        batches.map((content) =>
          relay.send({
            type: 'background',
            token: phone.token,
            environment: phone.environment,
            credential: phone.relayCredential,
            enc: sealBackground({ ...content, exp }, phone.pushKey),
          }),
        ),
      );

      return sent.find((result) => result !== 'sent') ?? 'sent';
    }),
  );

  await settlePhones(state, phones, results);
};

const hasPhones = (state: PushState) =>
  Boolean(apnsRelayOf(state)) && state.config.apnsDevices.length > 0;

export const clearPhones = (state: PushState, ids: string[], except?: string) =>
  state.quietTurn(async () => {
    if (!hasPhones(state)) return;

    const badge = await badgeNow(state);
    const moved = badge !== undefined && badge !== state.badge;
    const dismissing = except?.toLowerCase();

    state.badge = badge ?? state.badge;

    await Promise.all([
      quietPhones(
        state,
        clearedBatches(ids).map((cleared, index) =>
          index === 0 && badge !== undefined ? { cleared, badge } : { cleared },
        ),
        ({ token }) => token !== dismissing,
      ),
      moved && dismissing
        ? quietPhones(state, [{ badge }], ({ token }) => token === dismissing)
        : undefined,
    ]);
  });

// iOS keeps the count the last push carried, so a change nothing else brings goes as a silent push.
export const syncBadge = (state: PushState) =>
  state.quietTurn(async () => {
    if (!hasPhones(state)) return;

    const badge = await badgeNow(state);

    if (badge === undefined || badge === state.badge) return;

    state.badge = badge;
    await quietPhones(state, [{ badge }], () => true);
  });
