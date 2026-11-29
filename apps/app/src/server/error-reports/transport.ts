import type { makeFetchTransport } from '@sentry/bun';
import { isRecord } from '@visor/shared/json-shape';

type Transport = ReturnType<typeof makeFetchTransport>;

type Envelope = Parameters<Transport['send']>[0];

const NEVER = { infer_ip: 'never', infer_user_agent: 'never' } as const;

// The server SDK doesn't set infer_ip: never, so Sentry would otherwise derive geo from our socket IP before scrubbing.
const withoutIpInference = <E extends Envelope>(envelope: E): E => {
  const [, items] = envelope;

  for (const [header, item] of items) {
    const payload: unknown = item;

    if (!isRecord(payload)) {
      continue;
    }

    if (header.type === 'span') {
      payload.ingest_settings = NEVER;
    }

    if (header.type === 'event' || header.type === 'transaction') {
      const sdk = isRecord(payload.sdk) ? payload.sdk : {};
      const settings = isRecord(sdk.settings) ? sdk.settings : {};

      payload.sdk = { ...sdk, settings: { ...settings, infer_ip: NEVER.infer_ip } };
    }
  }

  return envelope;
};

export const neverInferringIp = (base: Transport): Transport => ({
  ...base,
  send: (envelope) => base.send(withoutIpInference(envelope)),
});
