import type { PaneRefusal } from '@visor/shared/browser-pane-refusal';
import type { PaneOperation } from '@visor/shared/browser-pane-relay';

import { REFUSALS, SCREENSHOT_TOO_LARGE, SNAPSHOT_TOO_LARGE } from '@/server/browser/page';

type Reason = Extract<PaneRefusal, { code: 'refused' }>['reason'];

export const PANE_MISSING =
  "The browser pane on the other computer didn't appear. Open this chat in that computer's Visor window, or set a Chrome endpoint.";

const reasons = (host: string, operation: PaneOperation) =>
  ({
    ...REFUSALS,
    address: `The pane on ${host} opens only web addresses, never that computer's files or loopback, so nothing happened.`,
    stale:
      'That element number is from an older snapshot of the page, so nothing happened. Take a fresh screen_snapshot and use its number.',
    'too-large': operation === 'screenshot' ? SCREENSHOT_TOO_LARGE : SNAPSHOT_TOO_LARGE,
  }) satisfies Record<Reason, string>;

/** What the agent hears when the host turned it down, in Visor's words, never the host's. */
export const agentMessage = (refusal: PaneRefusal, host: string, operation: PaneOperation) => {
  switch (refusal.code) {
    case 'off':
      return `Visor on ${host} doesn't let linked instances use its browser pane. Ask the owner to turn on Let linked instances use this Mac's browser pane in that computer's Settings.`;
    case 'pane-missing':
      return `The browser pane on ${host} didn't appear. Ask the owner to open this chat in that computer's Visor window.`;
    case 'not-found':
      return `That screen isn't one of this chat's pages on ${host}. List the screens again with screen_list.`;
    case 'refused':
      return reasons(host, operation)[refusal.reason];
    case 'failed':
      return `The browser pane on ${host} couldn't do that. Try again, or take a fresh screen_snapshot.`;
  }
};

/** What the owner hears when the pane didn't do what they asked from this instance's page. */
export const ownerMessage = (refusal: PaneRefusal) => {
  if (refusal.code === 'off')
    return "Turn on Let linked instances use this Mac's browser pane in that computer's Settings.";

  if (refusal.code === 'pane-missing') return PANE_MISSING;

  return "The browser pane on the other computer couldn't do that. Try again.";
};
