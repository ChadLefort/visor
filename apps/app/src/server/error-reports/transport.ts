import type { makeFetchTransport } from '@sentry/bun';
import { ObjectOrEmptySchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

type Transport = ReturnType<typeof makeFetchTransport>;

type Envelope = Parameters<Transport['send']>[0];

const PayloadSchema = z.object({
  sdk: z.catch(z.looseObject({ settings: ObjectOrEmptySchema }), { settings: {} }),
});

// The server SDK doesn't set infer_ip: never, so Sentry would otherwise derive geo from our socket IP before scrubbing.
const withoutIpInference = <E extends Envelope>(envelope: E): E => {
  const [, items] = envelope;

  for (const [header, item] of items) {
    const payload = z.safeParse(PayloadSchema, item);

    if (!payload.success) {
      continue;
    }

    if (header.type === 'event') {
      const { sdk } = payload.data;

      Object.assign(item, {
        sdk: { ...sdk, settings: { ...sdk.settings, infer_ip: 'never' } },
      });
    }
  }

  return envelope;
};

export const neverInferringIp = (base: Transport): Transport => ({
  ...base,
  send: (envelope) => base.send(withoutIpInference(envelope)),
});
