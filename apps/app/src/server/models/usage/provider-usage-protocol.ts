import {
  PROVIDER_USAGE_ANSWER_MAX_BYTES,
  PROVIDER_USAGE_PROTOCOL_VERSION,
  type ProviderUsageAccount,
  ProviderUsageAccountSchema,
  type ProviderUsageErrorCode,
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

/** A visor that answered in an older usage protocol, or turned the request down as one it can't read. */
export class OutdatedCliError extends Error {
  constructor(readonly executable: string) {
    super(`The visor at ${executable} is older than this Visor; rebuild it.`);
    this.name = 'OutdatedCliError';
  }
}

const UNREADABLE: ProviderUsageErrorCode = 'INVALID_REQUEST';

const AnswerSchema = z.looseObject({
  protocolVersion: z.number(),
  ok: z.boolean(),
  error: z.optional(z.looseObject({ code: z.string() })),
});

/** Whether a visor's answer is in another protocol version, or refuses the request as unreadable. */
export const isOutdatedAnswer = (text: string) => {
  try {
    const answer = AnswerSchema.safeParse(JSON.parse(text));

    return (
      answer.success &&
      (answer.data.protocolVersion !== PROVIDER_USAGE_PROTOCOL_VERSION ||
        answer.data.error?.code === UNREADABLE)
    );
  } catch {
    // Not JSON at all isn't an answer in another version.
    return false;
  }
};

export const parseProviderUsageResponse = (
  text: string,
  request: ProviderUsageRequest,
): ProviderUsageAccount | null => {
  if (Buffer.byteLength(text) > PROVIDER_USAGE_ANSWER_MAX_BYTES) return invalid();

  const response = ResponseSchema.safeParse(JSON.parse(text));

  if (!response.success || response.data.family !== request.family) return invalid();

  return response.data.account;
};
