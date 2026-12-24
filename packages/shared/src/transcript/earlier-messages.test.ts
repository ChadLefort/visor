import { expect, it } from 'bun:test';

import type { Message } from '../chats/transcript';
import { joinEarlier, keepSlid } from './earlier-messages';
import type { KeptMessages } from './earlier-messages';
import fixtures from './earlier-messages.fixtures.json';

const messages = (texts: string[] = []) =>
  texts.map((text): Message => ({ id: text.split(' ')[0] ?? '', role: 'assistant', text }));

// The Mac and iPhone read the same cases, so every client pages back alike.
it.each(fixtures)('$name', ({ latest, steps, shown }) => {
  let kept: KeptMessages = { latest: messages(latest), slid: [] };
  let pages: { messages: Message[]; before?: string }[] = [];

  for (const step of steps) {
    if (step.latest) {
      kept = keepSlid(kept, messages(step.latest));
    } else {
      pages = kept.before ? pages : [];
      kept = { ...kept, before: kept.before ?? kept.latest[0]?.id };
      pages.push({ messages: messages(step.page), before: step.before });
    }
  }

  expect(joinEarlier(kept.before ? pages : [], kept).map((item) => item.text)).toEqual(shown);
});
