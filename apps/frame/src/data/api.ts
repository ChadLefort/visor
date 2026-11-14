import { FRAME_PAGE_PATH, framePath } from '@visor/shared/frame';

export class FrameRequestError extends Error {
  constructor(
    readonly status: number | undefined,
    said?: string,
  ) {
    super(said ?? (status ? `Visor answered ${status}.` : "Visor didn't answer."));
  }
}

/** How long an action waits on Visor before it counts as failed, so no button stays busy. */
export const ACTION_MS = 15_000;

/** The `error` a refusal from Visor names, if it names one. */
const refusal = async (response: Response) => {
  const body: unknown = await response.json().catch(() => undefined);
  const error = body && typeof body === 'object' && 'error' in body ? body.error : undefined;

  return typeof error === 'string' ? error : undefined;
};

/** A request to Visor that fails as a FrameRequestError, with what Visor said when it refused. */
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

export const post = (path: string, body: unknown) =>
  request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export const pairFrame = (code: string) => post(framePath('pair'), { code });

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
