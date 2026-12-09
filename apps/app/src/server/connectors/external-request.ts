import { readBounded, readBoundedJson } from '@visor/shared/bounded-body';
import { RequestError } from '@visor/shared/responses';

const TIMEOUT_MS = 20_000;

type ExternalRequest = {
  service: string;
  url: string;
  headers: Record<string, string>;
  method?: string;
  body?: string;
  signal?: AbortSignal | undefined;
  refused?: (status: number) => Error | undefined;
};

const failure = (service: string, status: number) => {
  if (status >= 300 && status < 400) {
    return new RequestError(
      'unavailable',
      `${service} redirected Visor elsewhere. Use the address ${service} finally opens at.`,
    );
  }

  return new RequestError('unavailable', `${service} answered ${status}.`);
};

export const unexpectedAnswer = (service: string) =>
  new RequestError('unavailable', `${service} answered something unexpected.`);

/**
 * One request to a connector's server, bounded in time and never redirected, since a redirect
 * would carry its credentials to wherever it points. A refused answer throws once its body is
 * drained; an accepted one is read with `json` or `bytes`, each bounded in size too.
 */
export const requestExternal = async (
  fetchImpl: typeof fetch,
  { service, url, headers, method, body, signal, refused }: ExternalRequest,
) => {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const both = signal ? AbortSignal.any([signal, timeout]) : timeout;

  const response = await fetchImpl(url, {
    ...(method ? { method } : {}),
    ...(body === undefined ? {} : { body }),
    headers,
    redirect: 'manual',
    signal: both,
  }).catch(() => {
    throw new RequestError('unavailable', `${service} did not answer.`);
  });

  if (!response.ok) {
    await response.body?.cancel().catch(() => {
      // A refused answer's body is only drained, and may already be closed.
    });

    throw refused?.(response.status) ?? failure(service, response.status);
  }

  const read = { deadline: TIMEOUT_MS, signal: both };

  return {
    type: response.headers.get('content-type'),
    json: (limit: number) =>
      readBoundedJson(response.body, { ...read, limit }).catch(() => {
        throw unexpectedAnswer(service);
      }),
    bytes: (limit: number, tooBig: () => Error) =>
      readBounded(response.body, { ...read, limit }).catch(() => {
        throw tooBig();
      }),
  };
};
