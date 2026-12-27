import { PanePageRefusalSchema } from '~/server/browser/relay/pane-refusal';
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

export const REFUSALS = {
  detached:
    'That element is no longer on the page, so nothing happened. Take a fresh snapshot and use its number.',
  frame:
    'That element is inside a frame, where the screen tool doesn’t act. Open the frame’s own address, or pick another element.',
  moved:
    'The page moved to another address before the action ran, so nothing happened. Take a fresh snapshot.',
  scheme:
    'The page is no longer a web page or a local file, so nothing happened. Take a fresh snapshot.',
  'not-local':
    'fill_credential fills only on a local page, at a loopback or .localhost address, and this page isn’t one, so nothing was filled.',
  'wrong-site':
    'This page isn’t one of the login’s own sites served over HTTPS, so nothing was filled. Check the page’s address with the list action.',
  disabled:
    'That element is disabled, so nothing happened. Wait for the page to enable it, or take a fresh snapshot.',
  'read-only':
    'That field is read-only, so nothing was filled. Pick another from a fresh snapshot, or click it if it opens a picker.',
  'not-field':
    'That element isn’t a text field, so nothing was filled. Click it, or pick a field from a fresh snapshot.',
  secret:
    'That is a password or credential field, which type and press never fill. Fill it with fill_credential and a key name from .env.agent.local, or with the vault tool’s fill_login in a chat with vault logins.',
  'not-password':
    'A password goes only into a password field, and that isn’t one, so nothing was filled. Pick the password field from a fresh snapshot.',
  'not-plain':
    'A username or one-time code doesn’t go into a password field, so nothing was filled. Pick the matching field from a fresh snapshot.',
  'input-type':
    'That input isn’t one that takes text, so nothing was filled. Click it instead, or press keys on it.',
  'value-format':
    'That field didn’t take the value, so nothing was filled. A number field takes digits like 12.5, a date 2026-01-31, a time 14:30, both 2026-01-31T14:30, a month 2026-01 and a colour #ff8800.',
  file: 'That picks a file from the owner’s computer, which the screen tool can’t do yet, so nothing happened. Ask the owner to pick it.',
  dropdown:
    'That is a dropdown whose list the page can’t show here, so nothing happened. Pick from it with the choose action and the option’s words as text.',
  'not-dropdown':
    'That isn’t a plain dropdown, so nothing was chosen. Click it to open its list, then click the option.',
  'no-option':
    'The dropdown has no option with those words, or several that hold them, so nothing was chosen.',
  'moved-on':
    'The page moved to another address partway through the keys, so the rest weren’t pressed. Take a fresh snapshot.',
  'no-focus':
    'That element can’t take the keyboard, so nothing was pressed. Name the field or button inside it, click it first, or leave out the node to press where the cursor is.',
  covered:
    'Something else on the page covers that element, so the press didn’t reach it. Close what covers it, then try again.',
  unseen:
    'That element takes no room on the page, or stays outside the window, so it can’t be shown or pointed at. Use what holds it instead.',
  moving: 'That element never stopped moving, so nothing happened. Take a fresh snapshot.',
} as const satisfies Record<PanePageRefusal, string>;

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
