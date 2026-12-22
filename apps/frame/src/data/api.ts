import { FRAME_PAGE_PATH, framePath } from '@visor/frame-shared/wire/frame';
import * as z from 'zod/mini';

export class FrameRequestError extends Error {
  constructor(
    readonly status: number | undefined,
    said?: string,
  ) {
    super(said ?? (status ? `Visor answered ${status}.` : "Visor didn't answer."));
  }
}

export const ACTION_MS = 15_000;

const RefusalSchema = z.object({ error: z.string() });

const refusal = async (response: Response) => {
  const body = RefusalSchema.safeParse(await response.json().catch(() => undefined));

  return body.success ? body.data.error : undefined;
};

export const discard = (response: Response) => {
  void response.body?.cancel().catch(() => {});
};

export const request = async (path: string, init: RequestInit = {}) => {
  let response: Response;

  try {
    response = await fetch(path, {
      ...init,
      signal: AbortSignal.timeout(ACTION_MS),
    });
  } catch {
    throw new FrameRequestError(undefined);
  }

  if (!response.ok) throw new FrameRequestError(response.status, await refusal(response));

  return response;
};

export const send = (path: string, init?: RequestInit) => request(path, init).then(discard);

export const jsonBody = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const post = (path: string, body: unknown) => request(path, jsonBody(body));

export const requestJson = async <T>(
  path: string,
  schema: z.ZodMiniType<T>,
  init?: RequestInit,
) => {
  const response = await request(path, init);
  const result = schema.safeParse(await response.json().catch(() => undefined));

  if (!result.success) throw new FrameRequestError(response.status);

  return result.data;
};

export const sendJson = (path: string, body: unknown) => post(path, body).then(discard);

export const pairFrame = (code: string) => sendJson(framePath('pair'), { code });

export const photoUrl = (id: string) => framePath('photo', { id });

const PAGE_MS = 10_000;

/**
 * Whether Visor serves the frame's page right now, fresh from the network. The nightly reload waits
 * for this, so a Visor that is down never trades the night clock for the kiosk's error screen.
 */
export const pageIsUp = async () => {
  try {
    const response = await fetch(FRAME_PAGE_PATH, {
      cache: 'no-store',
      signal: AbortSignal.timeout(PAGE_MS),
    });

    await response.body?.cancel();

    return response.status === 200;
  } catch {
    return false;
  }
};
