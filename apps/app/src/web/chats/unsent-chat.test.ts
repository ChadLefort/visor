import { afterEach, expect, it } from 'bun:test';

import { dropUnsent, keepUnsent, takeUnsent } from './unsent-chat';
import type { UnsentChat } from './unsent-chat';

const chat = (content: string, left: boolean): UnsentChat => ({
  content,
  images: [],
  files: [],
  fileMentions: [],
  setup: {
    place: { kind: 'folder' },
    picked: undefined,
    links: { tickets: [], pulls: [] },
    awaiting: undefined,
  },
  about: '',
  left,
});

const page = () => {
  const texts: string[] = [];
  const close = takeUnsent(undefined, '', ({ content }) => texts.push(content));

  return { texts, close };
};

afterEach(dropUnsent);

it('text left in a closed New chat waits for the next one, not one already open beside it', () => {
  const beside = page();

  keepUnsent(undefined, chat('half a thought', true));
  expect(beside.texts).toEqual([]);

  const next = page();

  expect(next.texts).toEqual(['half a thought']);
  beside.close();
  next.close();
});

it('a message that could not start its chat comes back to the page that is open', () => {
  const open = page();

  keepUnsent(undefined, chat('plan the trip', false));
  expect(open.texts).toEqual(['plan the trip']);
  open.close();
});
