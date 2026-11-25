type Transport = ReturnType<typeof import('@sentry/bun').makeFetchTransport>;

type Envelope = Parameters<Transport['send']>[0];

const NEVER = { infer_ip: 'never', infer_user_agent: 'never' } as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Tells Sentry never to work out an IP address, or where it is, from the connection a report
 * arrives on. Without it Sentry reads one from the backend's own connection, and derives a city
 * and country before its scrubbing drops the address. Errors say so in their `sdk.settings` and
 * spans in their container's ingest settings; the SDK sets neither for a server.
 */
const withoutIpInference = <E extends Envelope>(envelope: E): E => {
  const [, items] = envelope;

  for (const [header, item] of items) {
    const payload: unknown = item;

    if (!isRecord(payload)) continue;

    if (header.type === 'span') payload.ingest_settings = NEVER;

    if (header.type === 'event' || header.type === 'transaction') {
      const sdk = isRecord(payload.sdk) ? payload.sdk : {};
      const settings = isRecord(sdk.settings) ? sdk.settings : {};

      payload.sdk = { ...sdk, settings: { ...settings, infer_ip: NEVER.infer_ip } };
    }
  }

  return envelope;
};

/** A transport that sends what `base` would, told never to infer an address. */
export const neverInferringIp = (base: Transport): Transport => ({
  ...base,
  send: (envelope) => base.send(withoutIpInference(envelope)),
});
