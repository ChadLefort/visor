import { readBoundedJson } from '@visor/shared/bounded-body';
import { errorCode } from '@visor/shared/fs-errors';
import { vmAt } from '@visor/shared/link/vm-address';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod';

import { certificateError } from './tls-errors';

export const PEER_CALL_MS = 10_000;

export const BRIEF_CALL_MS = 2500;

export const NEWER_PEER = 'A linked instance is newer. Update this one.';

export type PeerFetch = (url: string, init: BunFetchRequestInit) => Promise<Response>;

export const unreachable = (url: string, error: unknown, name?: string) => {
  const who = name ?? new URL(url).host;
  const code = certificateError(error);

  if (code) {
    return new RequestError(
      'unavailable',
      `${who}'s certificate isn't one this instance trusts (${code}). Run the same Visor on both, or link its .local address by code.`,
    );
  }

  return new RequestError(
    'unavailable',
    name
      ? `${name} isn't answering. It may be asleep or off this network.`
      : `${who} isn't answering.`,
  );
};

/**
 * Why a call reached nothing, for the log: the system's code as Bun's fetch reports it, like
 * EHOSTUNREACH when macOS refuses the local network, or that it timed out.
 */
export const unreachableReason = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'timed out';

  const code = errorCode(error);

  if (code) return code;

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

export const peerRefusal = (url: string, value: unknown, name = new URL(url).host) =>
  PeerErrorSchema.safeParse(value).data?.error ?? `${name} didn't take the link request.`;

// oxlint-disable-next-line visor/comments -- an older Visor answers an action it doesn't know as `invalid`, and only a path it doesn't know as `outdated`
export type PeerRefusedKind = 'outdated' | 'invalid' | 'unrecognized' | 'refused';

export class PeerRefusedError extends RequestError {
  constructor(
    readonly kind: PeerRefusedKind,
    message: string,
  ) {
    super('invalid-request', message);
    this.name = 'PeerRefusedError';
  }
}

export const isUnrecognized = (error: unknown) =>
  error instanceof PeerRefusedError && error.kind === 'unrecognized';

export const UNRECOGNIZED_LIMIT_MS = 24 * 60 * 60_000;

export const unrecognizedBy = (name: string) =>
  `${name} doesn't recognize this instance. Check that both computers' clocks are right and that they're still linked.`;

type Refused = { name: string; reason: string; work: string };

const SAYS: Record<PeerRefusedKind, (refused: Refused) => string> = {
  outdated: ({ name, work }) => `${name} needs updating before it can ${work}.`,
  invalid: ({ name, reason, work }) =>
    `${name} turned it away: ${reason} It may need updating to ${work}.`,
  unrecognized: ({ name }) => unrecognizedBy(name),
  refused: ({ name, reason }) => `${name} turned it away: ${reason}`,
};

export const turnedAway = (
  { url, name }: { url: string; name: string },
  error: RequestError,
  work: string,
) =>
  error instanceof PeerRefusedError && !vmAt(url)
    ? SAYS[error.kind]({ name, reason: error.message, work })
    : error.message;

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
