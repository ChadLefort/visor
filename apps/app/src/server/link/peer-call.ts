import { readBoundedJson } from '@visor/shared/bounded-body';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { certificateError } from './tls-errors';

export const PEER_CALL_MS = 10_000;

export const BRIEF_CALL_MS = 2500;

export type PeerFetch = (url: string, init: BunFetchRequestInit) => Promise<Response>;

/** Why another instance couldn't be reached: a certificate this one doesn't trust, or no answer. */
export const unreachable = (url: string, error: unknown) => {
  const host = new URL(url).host;
  const code = certificateError(error);

  return new WorkflowControlError(
    'unavailable',
    code
      ? `${host}'s certificate isn't one this instance trusts (${code}). Run the same Visor on both, or link its .local address by code.`
      : `${host} isn't answering.`,
  );
};

/**
 * Why a call reached nothing, for the log: the system's code as Bun's fetch reports it, like
 * EHOSTUNREACH when macOS refuses the local network, or that it timed out.
 */
export const unreachableReason = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'timed out';

  const code = error instanceof Error ? (error as { code?: unknown }).code : undefined;

  if (typeof code === 'string' && code) return code;

  return error instanceof Error ? error.message : 'unknown error';
};

type PostOptions = Pick<BunFetchRequestInit, 'redirect' | 'tls'> & { limit: number };

export const postToPeer = async (
  fetcher: PeerFetch,
  url: string,
  path: string,
  body: unknown,
  { limit, ...init }: PostOptions,
) => {
  const signal = AbortSignal.timeout(PEER_CALL_MS);

  const response = await fetcher(`${url}${path}`, {
    ...init,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  }).catch((error: unknown) => {
    throw unreachable(url, error);
  });

  const value = await readBoundedJson(response.body, { limit, signal }).catch(() => undefined);

  return { response, value };
};

// Shown to the owner, from an instance that may not be trusted yet.
export const PeerErrorSchema = z.object({ error: z.string().max(300) });

export const peerRefusal = (url: string, value: unknown) =>
  PeerErrorSchema.safeParse(value).data?.error ??
  `${new URL(url).host} didn't take the link request.`;

/** Whether anything answers at an instance's address. Any answer resolves, a redirect included. */
export const knock = (
  fetcher: PeerFetch,
  url: string,
  timeoutMs: number,
  trust: Pick<BunFetchRequestInit, 'tls'> = {},
) =>
  fetcher(`${url}/`, {
    method: 'HEAD',
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
    ...trust,
  });
