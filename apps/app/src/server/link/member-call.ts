import { readBoundedJson } from '@visor/shared/bounded-body';
import { WorkflowControlError } from '@visor/shared/responses';

import { certificateError } from './tls-errors';
import { type LinkState, post, unreachable } from './trade';

type MemberCall = {
  path: string;
  input: unknown;
  deadlineMs: number;
  readDeadlineMs?: number;
  responseLimit: number;
  refusalLimit: number;
  unreadable: () => Error;
  /** The error for a post nothing answered, unless the caller throws its own first. */
  unanswered: () => Error;
};

const changed = () => new WorkflowControlError('unavailable', 'The linked instance changed.');

/** Posts to a currently linked member, signed, and reads its bounded reply while it stays linked. */
export const memberCall = async (
  state: LinkState,
  url: string,
  call: MemberCall,
  signal?: AbortSignal,
) => {
  const config = state.config;
  const member = config?.group.members.find((item) => item.url === url && item.url !== config.self);

  if (!config || !member)
    throw new WorkflowControlError('invalid-request', 'Choose a currently linked instance.');

  const current = () =>
    state.config === config &&
    state.config.group.members.some((item) => item.url === url && item.keyHash === member.keyHash);

  const combined = AbortSignal.any([
    AbortSignal.timeout(call.deadlineMs),
    ...(signal ? [signal] : []),
  ]);

  const response = await post(state, url, call.path, call.input, {
    signal: combined,
    signedBy: config,
  }).catch((error: unknown) => {
    const unanswered = call.unanswered();

    throw certificateError(error) ? unreachable(url, error) : unanswered;
  });

  if (!current()) throw changed();

  const read = await readBoundedJson(response.body, {
    limit: response.ok ? call.responseLimit : call.refusalLimit,
    deadline: call.readDeadlineMs,
    signal: combined,
  }).catch(() => {
    if (response.ok) throw call.unreadable();

    return undefined;
  });

  if (!current()) throw changed();

  return { response, read };
};
