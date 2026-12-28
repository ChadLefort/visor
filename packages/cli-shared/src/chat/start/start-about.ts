import type { ChatAbout } from '@visor/cli-shared/app/view';
import { withLink } from '@visor/shared/chats/chat-place';
import { parsePullUrl } from '@visor/shared/github/github';

import { joinDrafts } from '../drafts/drafts';
import { linksOf, movedTo } from '../drafts/setup';
import { draftKeyOf } from '../screen/store';
import type { ChatStore } from '../screen/store';

export const startAbout = (store: ChatStore, { agent, place, pull, ticket, text }: ChatAbout) => {
  const { newChat, changeSetup, draft } = store.getState();

  newChat();

  if (agent) changeSetup((setup) => ({ ...setup, agent }));

  if (place) {
    changeSetup((setup) => movedTo(setup, { place: { kind: 'chosen', ...place } }));
  }

  if (pull) {
    const number = Number(parsePullUrl(pull)?.number);

    changeSetup((setup) => ({
      ...setup,
      links: withLink(linksOf(setup), { kind: 'pull', url: pull, number }),
    }));
  }

  if (ticket) {
    changeSetup((setup) => ({
      ...setup,
      links: withLink(linksOf(setup), { kind: 'ticket', ...ticket }),
    }));
  }

  if (text) {
    const state = store.getState();
    const box = draftKeyOf(state);
    const written = state.drafts[box];

    if (!written?.includes(text)) draft(box, joinDrafts(written, text));
  }
};
