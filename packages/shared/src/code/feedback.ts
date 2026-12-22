import { MAX_MESSAGE_LENGTH } from '../chats/messages';
import { commentHint, commentIdLine } from './comment-ids';
import type { CodeComment } from './comments';
import { commentLocation, REVIEW_HEADING, snippetLocation } from './review';

type ReviewItem = {
  label: string;
  file: string;
  where?: string;
  excerpt: string;
  text: string;
  id?: string;
};

const commentItem = (comment: CodeComment): ReviewItem => ({
  label: comment.path,
  file: comment.path,
  where: commentLocation(comment),
  excerpt: comment.text,
  text: comment.note ?? '',
  id: comment.id,
});

const snippetWhere = ({ whole, replyTo }: CodeComment) => {
  if (replyTo) return { where: `replying to “${replyTo.text}”` };

  return whole ? { where: '(whole file)' } : {};
};

// A reply carries the id of its thread, so that's what the agent answers or resolves.
const snippetItem = (snippet: CodeComment): ReviewItem => ({
  label: snippetLocation(snippet),
  file: snippet.path,
  ...snippetWhere(snippet),
  excerpt: snippet.text,
  text: snippet.note ?? '',
  id: snippet.replyTo?.id ?? snippet.id,
});

const fenceFor = (text: string) => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));

  return '`'.repeat(Math.max(3, longest + 1));
};

type Feedback = {
  typed: string;
  note?: string;
  comments?: CodeComment[];
  snippets?: CodeComment[];
};

export const feedbackWriter = (languageOf: (path: string) => string) => {
  const fenced = (code: string, file: string) => {
    const fence = fenceFor(code);

    return `${fence}${languageOf(file)}\n${code.trimEnd()}\n${fence}`;
  };

  const snippetMessage = (snippet: CodeComment) =>
    snippet.whole
      ? `\`${snippet.path}\``
      : `\`${snippetLocation(snippet)}\`\n${fenced(snippet.text, snippet.path)}`;

  const reviewItem = ({ label, file, where, excerpt, text, id }: ReviewItem, index: number) =>
    [
      `### ${index + 1}. \`${label}\`${where ? ` ${where}` : ''}${id ? `\n${commentIdLine(id)}` : ''}`,
      excerpt.trim() ? fenced(excerpt, file) : '',
      text.trim(),
    ]
      .filter(Boolean)
      .join('\n\n');

  const formatItems = (note: string, items: ReviewItem[]) =>
    [
      items.some(({ id }) => id) ? commentHint(REVIEW_HEADING) : REVIEW_HEADING,
      note.trim(),
      ...items.map(reviewItem),
    ]
      .filter(Boolean)
      .join('\n\n');

  const feedbackMessage = ({ typed, note = '', comments = [], snippets = [] }: Feedback) => {
    const items = [
      ...comments.map(commentItem),
      ...snippets.filter((snippet) => snippet.note).map(snippetItem),
    ];

    const opening = items.length
      ? formatItems([comments.length ? note.trim() : '', typed].filter(Boolean).join('\n\n'), items)
      : typed;

    return [opening, ...snippets.filter((snippet) => !snippet.note).map(snippetMessage)]
      .filter(Boolean)
      .join('\n\n');
  };

  return {
    feedbackMessage,
    snippetMessage,
    formatReview: (note: string, comments: CodeComment[]) =>
      formatItems(note, comments.map(commentItem)),
  };
};

export const assertFitsMessage = (content: string) => {
  if (content.length > MAX_MESSAGE_LENGTH) {
    throw new Error('That’s too much for one message. Remove a chip, or send less at once.');
  }
};
