import {
  PROVIDER_USAGE_PROTOCOL_VERSION,
  type ProviderUsageAccount,
  ProviderUsageAccountSchema,
  type ProviderUsageRequest,
} from '@visor/shared/models/provider-usage';
import * as z from 'zod';

const invalid = (): never => {
  throw new Error('Usage is unavailable.');
};

// What the usage CLI prints for one family. Only a reading that worked has limits.
const ResponseSchema = z.object({
  protocolVersion: z.literal(PROVIDER_USAGE_PROTOCOL_VERSION),
  ok: z.literal(true),
  family: z.string(),
  account: z.nullable(
    ProviderUsageAccountSchema.check(
      z.refine((account) => account.status === 'success' || account.limits.length === 0),
    ),
  ),
});

export const parseProviderUsageResponse = (
  text: string,
  request: ProviderUsageRequest,
): ProviderUsageAccount | null => {
  if (Buffer.byteLength(text) > 65536) return invalid();

  const response = ResponseSchema.safeParse(JSON.parse(text));

  if (!response.success || response.data.family !== request.family) return invalid();

  return response.data.account;
};
