import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

const RefusalSchema = z.object({ error: z.string() });

export const answerOf = async (response: Response): Promise<unknown> => {
  if (response.ok) return response.json();

  throw new RequestError(
    response.status < 500 ? 'invalid-request' : 'unavailable',
    RefusalSchema.safeParse(await response.json().catch(() => undefined)).data?.error ??
      'The VM’s Visor refused the request.',
  );
};
