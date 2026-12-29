import { PanePageRefusalSchema, REFUSALS } from '~/server/browser/relay/pane-refusal';
import type { PanePageRefusal, PaneRefusal } from '~/server/browser/relay/pane-refusal';

export class BrowserRefusal extends Error {
  constructor(
    message: string,
    readonly refusal: PaneRefusal,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export const replyTooLarge = () =>
  new BrowserRefusal('The reply is too large for the link.', {
    code: 'refused',
    reason: 'too-large',
  });

export class Refused extends BrowserRefusal {
  constructor(message: string, reason?: PanePageRefusal) {
    super(message, reason ? { code: 'refused', reason } : { code: 'failed' });
  }
}

export const refused = (reason: PanePageRefusal, more = '') =>
  new Refused(`${REFUSALS[reason]}${more}`, reason);

export const refusalFor = (answer: unknown) => {
  const reason = PanePageRefusalSchema.safeParse(answer);

  return reason.success
    ? refused(reason.data)
    : new Refused(
        'Chrome refused the action, so nothing happened. Take a fresh snapshot and try again.',
      );
};
