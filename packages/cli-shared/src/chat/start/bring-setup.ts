import { placeRequest } from '@visor/shared/chats/chat-place';

import { boxFilled } from '../screen/drafts';
import type { Drafts } from '../screen/drafts';
import { NEW_CHAT_DRAFT } from '../screen/store';
import type { ChatStore } from '../screen/store';
import { linksOf } from './setup';
import type { Setup } from './setup';

export const hasStash = ({
  stashes,
  stashedAttachments,
}: Pick<Drafts, 'stashes' | 'stashedAttachments'>) =>
  boxFilled({ drafts: stashes, attachments: stashedAttachments }, NEW_CHAT_DRAFT);

export const isWritten = (drafts: Omit<Drafts, 'files'>) =>
  boxFilled(drafts, NEW_CHAT_DRAFT) || hasStash(drafts);

const runsAt = ({ where, vm }: Setup) => [where && placeRequest(where.project, where.place), vm];

const joined = (one: Setup, two: Setup): Setup => {
  const [mine, theirs] = [linksOf(one), linksOf(two)];
  const known = new Set(mine.tickets.map(({ key }) => key));

  return {
    ...one,
    agent: one.agent ?? two.agent,
    planned: one.planned ?? two.planned,
    links: {
      tickets: [...mine.tickets, ...theirs.tickets.filter(({ key }) => !known.has(key))],
      pulls: [...new Set([...mine.pulls, ...theirs.pulls])],
    },
    unsure:
      one.unsure ?? two.unsure ?? (Bun.deepEquals(runsAt(one), runsAt(two)) ? undefined : true),
  };
};

export const bringSetup = (store: ChatStore, setup: Setup) => {
  const state = store.getState();

  state.changeSetup((current) => (isWritten(state) ? joined(current, setup) : setup));
};
