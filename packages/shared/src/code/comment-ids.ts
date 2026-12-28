// A comment's id rides right under its heading in a review, for the agent's eyes. Only these exact
// forms count, since the code a review quotes can hold HTML comments of its own.
export const COMMENT_ID_LINE = /^(### \d+\. .*)\n<!-- comment: ([\w-]{1,64}) -->$/gm;

const HINT =
  '<!-- Each comment below has its id under its heading. Once you have made the change one asks for, call `comment` with action `resolve`, that id and a short reason. Answer a question with action `reply` and leave it open. -->';

const OLD_HINTS = [
  '<!-- Each comment below has its id under its heading. Once you have dealt with one, call `comment` with action `resolve`, that id and a short reason. -->',
  '<!-- Each comment below has its id under its heading. Once you have dealt with one, call `resolve_comment` with that id and a short reason. -->',
] as const;

export const COMMENT_HINTS = [HINT, ...OLD_HINTS] as const;

export const commentHint = (heading: string) => `${heading}\n${HINT}`;

export const commentIdLine = (id: string) => `<!-- comment: ${id} -->`;

export const commentIdsIn = (text: string) =>
  [...text.matchAll(COMMENT_ID_LINE)].flatMap(([, , id]) => id ?? []);

export const hideCommentIds = (text: string) =>
  COMMENT_HINTS.reduce(
    (shown, hint) => shown.replace(`\n${hint}`, ''),
    text.replace(COMMENT_ID_LINE, '$1'),
  );
