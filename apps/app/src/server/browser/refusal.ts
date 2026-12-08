import type { PaneRefusal } from '~/server/browser/relay/pane-refusal';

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
