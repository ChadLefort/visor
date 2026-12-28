import { BoundedBodyError, readBounded, readBoundedJson } from '@visor/shared/bounded-body';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { clip } from '~/server/chats/text';

const RefusalSchema = z.object({ error: z.string() });

const REASON_LENGTH = 500;

export const ANSWER_BYTES = 32 * 1024 * 1024;

export const tooMuch = () =>
  new RequestError('unavailable', 'The VM’s Visor sent more than Visor here reads at once.');

const notRead = (error: unknown): never => {
  throw error instanceof BoundedBodyError && error.reason === 'too-large' ? tooMuch() : error;
};

const bodyOf = (response: Response) =>
  readBoundedJson(response.body, { limit: ANSWER_BYTES }).catch(notRead);

export const textOf = async (body: ReadableStream<Uint8Array> | null, limit = ANSWER_BYTES) =>
  new TextDecoder().decode(await readBounded(body, { limit }).catch(notRead));

export const answerOf = async (response: Response): Promise<unknown> => {
  if (response.ok) return bodyOf(response);

  throw new RequestError(
    response.status < 500 ? 'invalid-request' : 'unavailable',
    clip(
      RefusalSchema.safeParse(await bodyOf(response).catch(() => undefined)).data?.error ??
        'The VM’s Visor refused the request.',
      REASON_LENGTH,
    ),
  );
};
