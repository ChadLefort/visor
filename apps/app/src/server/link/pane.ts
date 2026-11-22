import { readBoundedJson } from '@visor/shared/bounded-body';
import { PaneRefusalSchema } from '@visor/shared/browser-pane-refusal';
import {
  PANE_LINK_PATH,
  PANE_OPERATIONS,
  type PaneOperation,
  type PaneRequest,
  type PaneResponse,
} from '@visor/shared/browser-pane-relay';
import { WorkflowControlError } from '@visor/shared/responses';
import type * as z from 'zod/mini';

import { certificateError } from './tls-errors';
import { type LinkState, post, unreachable } from './trade';

export type PaneRefusal = z.output<typeof PaneRefusalSchema>;

/** The computer with the pane turned an operation down; nothing in it comes from a page. */
export class PaneRefusedError extends Error {
  readonly refusal: PaneRefusal;

  constructor(refusal: PaneRefusal) {
    super(`The pane's computer refused the operation: ${refusal.code}.`);
    this.refusal = refusal;
  }
}

// A refusal is one short code, so anything longer isn't one.
const REFUSAL_BYTES = 1024;

const unreadable = () =>
  new WorkflowControlError(
    'unavailable',
    'The computer with the browser pane sent a reply it couldn’t read.',
  );

const changed = () => new WorkflowControlError('unavailable', 'The linked instance changed.');

const notAnswering =
  (url: string, signal?: AbortSignal) =>
  (error: unknown): never => {
    signal?.throwIfAborted();

    if (certificateError(error)) throw unreachable(url, error);

    throw new WorkflowControlError(
      'unavailable',
      'The computer with the browser pane isn’t answering. Check that its Visor is running.',
    );
  };

// The reply's JSON, or nothing for a refusal that can't be read.
const readReply = (response: Response, limit: number, signal: AbortSignal): Promise<unknown> =>
  readBoundedJson(response.body, {
    limit: response.ok ? limit : REFUSAL_BYTES,
    signal,
  }).catch(() => {
    if (response.ok) throw unreadable();

    return undefined;
  });

/** Asks another linked instance's browser pane to act for one of this instance's chats. */
export const paneRequest = async <O extends PaneOperation>(
  state: LinkState,
  url: string,
  operation: O,
  body: PaneRequest<NoInfer<O>>,
  signal?: AbortSignal,
): Promise<PaneResponse<O>> => {
  const contract = PANE_OPERATIONS[operation];
  const input = contract.request.parse(body);
  const config = state.config;
  const member = config?.group.members.find((item) => item.url === url && item.url !== config.self);

  if (!config || !member)
    throw new WorkflowControlError('invalid-request', 'Choose a currently linked instance.');

  const current = () =>
    state.config === config &&
    state.config.group.members.some((item) => item.url === url && item.keyHash === member.keyHash);

  const combined = AbortSignal.any([
    AbortSignal.timeout(contract.deadlineMs),
    ...(signal ? [signal] : []),
  ]);

  const response = await post(state, url, `${PANE_LINK_PATH}${contract.suffix}`, input, {
    signal: combined,
    signedBy: config,
  }).catch(notAnswering(url, signal));

  if (!current()) throw changed();

  const read = await readReply(response, contract.responseLimit, combined);

  if (!current()) throw changed();

  if (!response.ok) {
    const refusal = PaneRefusalSchema.safeParse(read);

    throw new PaneRefusedError(refusal.success ? refusal.data : { code: 'failed' });
  }

  const reply = contract.response.safeParse(read);

  if (!reply.success) throw unreadable();

  return reply.data as PaneResponse<O>;
};
