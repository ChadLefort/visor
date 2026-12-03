/** A subagent's or council's name, which is its file's name without `.md` and what `@` mentions. */
export const DEFINITION_NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}$/u;

export const DEFINITION_NAME_ERROR =
  'Use letters, numbers, dots, hyphens and underscores, starting with a letter or number.';
