import { fnv1a } from '../hashing/fnv1a';

export const REVIEW_STORAGE_KEY = 'visor:review:state';

export const MAX_VIEWED_FILES = 2000;

export const NO_LINES_TO_SHOW =
  'No lines to show. The file is binary, too large, or only its name changed.';

export const TEST_FILE_PATTERN =
  /(^|\/)(__tests__|__mocks__|tests?|specs?|e2e)\/|\.(test|spec|e2e)\.[^/]+$|_test\.\w+$/;

export const isTestFile = (name: string) => TEST_FILE_PATTERN.test(name);

export type ViewedFileInput = {
  name: string;
  prevObjectId?: string;
  newObjectId?: string;
  deletionLines?: readonly string[];
  additionLines?: readonly string[];
};

// Like GitHub, a viewed mark belongs to one version of a file's change and clears when it changes.
export const fileFingerprint = ({
  name,
  prevObjectId,
  newObjectId,
  deletionLines = [],
  additionLines = [],
}: ViewedFileInput) =>
  newObjectId || prevObjectId
    ? `${name}:${prevObjectId ?? ''}..${newObjectId ?? ''}`
    : `${name}:${fnv1a([...deletionLines, '\0', ...additionLines].join('\n')).toString(36)}`;

export const keptViewed = (viewed: Iterable<string>) =>
  [...new Set(viewed)].slice(-MAX_VIEWED_FILES);

export const withViewed = (viewed: Iterable<string>, fingerprint: string, value: boolean) => {
  const others = [...viewed].filter((each) => each !== fingerprint);

  return value ? [...others, fingerprint] : others;
};
