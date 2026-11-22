import { type PaneRefusal, PaneRefusalSchema } from '@visor/shared/browser-pane-refusal';
import {
  PANE_LINK_PATH,
  PANE_OPERATIONS,
  type PaneOperation,
  type PaneRequest,
  type PaneResponse,
} from '@visor/shared/browser-pane-relay';
import { WorkflowControlError } from '@visor/shared/responses';

import { memberCall } from './member-call';
import type { LinkState } from './trade';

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

// The pane's computer stops an operation at its deadline and answers why, which takes this long
// to arrive.
const ANSWER_MARGIN_MS = 3000;

const unreadable = () =>
  new WorkflowControlError(
    'unavailable',
    'Visor couldn’t read the reply from the computer with the browser pane.',
  );

export const paneRequest = async <O extends PaneOperation>(
  state: LinkState,
  url: string,
  operation: O,
  body: PaneRequest<NoInfer<O>>,
  signal?: AbortSignal,
): Promise<PaneResponse<O>> => {
  const contract = PANE_OPERATIONS[operation];

  const { response, read } = await memberCall(
    state,
    url,
    {
      path: `${PANE_LINK_PATH}${contract.suffix}`,
      input: contract.request.parse(body),
      deadlineMs: contract.deadlineMs + ANSWER_MARGIN_MS,
      responseLimit: contract.responseLimit,
      refusalLimit: REFUSAL_BYTES,
      unreadable,
      unanswered: () => {
        signal?.throwIfAborted();

        return new WorkflowControlError(
          'unavailable',
          'The computer with the browser pane isn’t answering. Check that its Visor is running.',
        );
      },
    },
    signal,
  );

  if (!response.ok) {
    const refusal = PaneRefusalSchema.safeParse(read);

    throw new PaneRefusedError(refusal.success ? refusal.data : { code: 'failed' });
  }

  const reply = contract.response.safeParse(read);

  if (!reply.success) throw unreadable();

  return reply.data as PaneResponse<O>;
};
