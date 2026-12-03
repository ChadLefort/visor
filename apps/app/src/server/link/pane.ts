import { PaneRefusalSchema } from '@visor/shared/browser/browser-pane-refusal';
import type { PaneRefusal } from '@visor/shared/browser/browser-pane-refusal';
import { PANE_LINK_PATH, PANE_OPERATIONS } from '@visor/shared/browser/browser-pane-relay';
import type {
  PaneOperation,
  PaneRequest,
  PaneResponse,
} from '@visor/shared/browser/browser-pane-relay';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { memberCall } from './member-call';
import type { LinkState } from './trade';

export class PaneRefusedError extends Error {
  readonly refusal: PaneRefusal;

  constructor(refusal: PaneRefusal) {
    super(`The pane's computer refused the operation: ${refusal.code}.`);
    this.refusal = refusal;
  }
}

const RESPONSES: { [K in PaneOperation]: { response: z.core.$ZodType<PaneResponse<K>> } } =
  PANE_OPERATIONS;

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

  const reply = z.safeParse(RESPONSES[operation].response, read);

  if (!reply.success) throw unreadable();

  return reply.data;
};
