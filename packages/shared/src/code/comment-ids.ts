// A comment's id rides right under its heading in a review, for the agent's eyes. Only these exact
// forms count, since the code a review quotes can hold HTML comments of its own.
const ID_LINE = /^(### \d+\. .*)\n<!-- comment: ([\w-]{1,64}) -->$/gm;

const HINT =
  '<!-- Each comment below has its id under its heading. Once you have dealt with one, call `comment` with action `resolve`, that id and a short reason. -->';

// Reviews sent before the comment tools merged still carry this one.
const OLD_HINT =
  '<!-- Each comment below has its id under its heading. Once you have dealt with one, call `resolve_comment` with that id and a short reason. -->';

export const commentHint = (heading: string) => `${heading}\n${HINT}`;

export const commentIdLine = (id: string) => `<!-- comment: ${id} -->`;

export const commentIdsIn = (text: string) =>
  [...text.matchAll(ID_LINE)].flatMap(([, , id]) => id ?? []);

export const hideCommentIds = (text: string) =>
  text.replace(ID_LINE, '$1').replace(`\n${HINT}`, '').replace(`\n${OLD_HINT}`, '');
