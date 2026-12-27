export const DEFINITION_NAME_MAX = 80;

export const DEFINITION_NAME = new RegExp(
  String.raw`^[\p{L}\p{N}][\p{L}\p{N}._-]{0,${DEFINITION_NAME_MAX - 1}}$`,
  'u',
);

export const DEFINITION_NAME_ERROR =
  'Use letters, numbers, dots, hyphens and underscores, starting with a letter or number.';
