import { ADDRESS_REFUSED, SCREENSHOT_TOO_LARGE, SNAPSHOT_TOO_LARGE } from '~/server/browser/page';
import { REFUSALS } from '~/server/browser/refusal';

import type { PaneRefusal } from './pane-refusal';
import type { PaneOperation } from './pane-relay';

type Reason = Extract<PaneRefusal, { code: 'refused' }>['reason'];

export const PANE_MISSING =
  "The browser pane on the other computer didn't appear. Open this chat in that computer's Visor window, or set a Chrome debugging address in Settings, Browser.";

const REASONS = {
  ...REFUSALS,
  address: ADDRESS_REFUSED,
  stale:
    'That number is from a page this tab has since left, so nothing happened. Name the element instead, like button "Save", or take a fresh snapshot.',
  missing:
    'Nothing on the page matched that, so nothing happened. Take a snapshot to see what it has.',
  selector:
    'That is a CSS or XPath selector, which the screen tool doesn’t take, so nothing happened. Name the element as a snapshot does, like button "Save".',
  several:
    'Several elements match that, so nothing happened. Say what the one you mean is in, like button "Edit" in row "Ada", or pass its number from a snapshot.',
} satisfies Record<Exclude<Reason, 'too-large'>, string>;

export const agentMessage = (refusal: PaneRefusal, host: string, operation: PaneOperation) => {
  switch (refusal.code) {
    case 'off':
      return `Visor on ${host} doesn't let linked instances use its browser pane. Ask the owner to turn that on in Settings, Browser on ${host}.`;
    case 'pane-missing':
      return `The browser pane on ${host} didn't appear. Ask the owner to open this chat in that computer's Visor window.`;
    case 'not-found':
      return `That screen isn't one of this chat's pages on ${host}. List the screens again with the list action.`;
    case 'refused':
      if (refusal.reason !== 'too-large') return REASONS[refusal.reason];

      return operation === 'screenshot' ? SCREENSHOT_TOO_LARGE : SNAPSHOT_TOO_LARGE;
    case 'failed':
      return `The browser pane on ${host} couldn't do that. Try again, or take a fresh snapshot.`;
  }
};

export const ownerMessage = (refusal: PaneRefusal) => {
  if (refusal.code === 'off') {
    return "The other computer doesn't let linked instances use its browser pane yet. Turn that on in its Settings, Browser.";
  }

  if (refusal.code === 'pane-missing') return PANE_MISSING;

  return "The browser pane on the other computer couldn't do that. Try again.";
};
