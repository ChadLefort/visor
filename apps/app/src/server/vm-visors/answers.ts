import { BoundedBodyError, readBoundedJson } from '@visor/shared/bounded-body';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

const RefusalSchema = z.object({ error: z.string() });

export const ANSWER_BYTES = 32 * 1024 * 1024;

export const tooMuch = () =>
  new RequestError('unavailable', 'The VM’s Visor sent more than Visor here reads at once.');

const bodyOf = (response: Response) =>
  readBoundedJson(response.body, { limit: ANSWER_BYTES }).catch((error: unknown) => {
    throw error instanceof BoundedBodyError && error.reason === 'too-large' ? tooMuch() : error;
  });

export const answerOf = async (response: Response): Promise<unknown> => {
  if (response.ok) return bodyOf(response);

  throw new RequestError(
    response.status < 500 ? 'invalid-request' : 'unavailable',
    RefusalSchema.safeParse(await bodyOf(response).catch(() => undefined)).data?.error ??
      'The VM’s Visor refused the request.',
  );
};
