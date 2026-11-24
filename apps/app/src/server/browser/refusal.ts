import type { PaneRefusal } from '@visor/shared/browser-pane-refusal';

/** An error a linked instance hears by its wire code; its message holds nothing from the page. */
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
