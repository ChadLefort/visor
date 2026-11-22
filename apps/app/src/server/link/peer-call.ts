import { readBoundedJson } from '@visor/shared/bounded-body';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { certificateError } from './tls-errors';

/** How long another instance has to answer a call. */
export const PEER_CALL_MS = 10_000;

/** How long another instance has for a quick question the owner waits on, like whether it's up. */
export const BRIEF_CALL_MS = 2500;

/** Fetches from another instance, with what the caller trusts for it. */
export type PeerFetch = (url: string, init: BunFetchRequestInit) => Promise<Response>;

/** Why another instance couldn't be reached: a certificate this one doesn't trust, or no answer. */
const unreachable = (url: string, error: unknown) => {
  const host = new URL(url).host;
  const code = certificateError(error);

  return new WorkflowControlError(
    'unavailable',
    code
      ? `${host}'s certificate isn't one this instance trusts (${code}). Run the same Visor on both, or link its .local address by code.`
      : `${host} isn't answering.`,
  );
};

type PostOptions = Pick<BunFetchRequestInit, 'redirect' | 'tls'> & { limit: number };

/** Posts JSON to another instance; its reply reads as undefined unless it's JSON within `limit`. */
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
const PeerErrorSchema = z.object({ error: z.string().max(300) });

/** What another instance said was wrong with a call, or that it didn't take it. */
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
