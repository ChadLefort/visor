import { MENTION_START } from '@visor/shared/mentions';

const QUERY = new RegExp(`${MENTION_START.source}([^\\s@]*)$`, 'u');

export type MentionQuery = { from: number; to: number; query: string };

/** A standalone @ token at the caret, not an email address or a selected range. */
export const mentionQuery = (
  content: string,
  start: number,
  end = start,
): MentionQuery | undefined => {
  if (start !== end || start < 0 || start > content.length) return;

  const match = QUERY.exec(content.slice(0, start));

  if (!match || match[1] === undefined || match[1].length > 300) return;

  return { from: start - match[1].length - 1, to: start, query: match[1] };
};

export const replaceMentionQuery = (content: string, mention: MentionQuery, insert: string) => ({
  content: content.slice(0, mention.from) + insert + content.slice(mention.to),
  cursor: mention.from + insert.length,
});

/** An `@` with nothing typed after it, before a space or the end of the text, not a token's start. */
export const bareMention = (content: string, { to, query }: MentionQuery) =>
  !query && !/\S/.test(content[to] ?? '');
