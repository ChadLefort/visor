import { fnv1a } from '../hashing/fnv1a';

type FileChange = {
  name: string;
  prevObjectId?: string;
  newObjectId?: string;
  deletionLines: readonly string[];
  additionLines: readonly string[];
};

const MAX_VIEWED = 2000;

export const fileFingerprint = (file: FileChange) =>
  file.newObjectId || file.prevObjectId
    ? `${file.name}:${file.prevObjectId ?? ''}..${file.newObjectId ?? ''}`
    : `${file.name}:${fnv1a([...file.deletionLines, '\0', ...file.additionLines].join('\n')).toString(36)}`;

export const keptViewed = (viewed: Iterable<string>) => [...new Set(viewed)].slice(-MAX_VIEWED);

export const withViewed = (viewed: Iterable<string>, fingerprint: string, value: boolean) => {
  const others = [...viewed].filter((each) => each !== fingerprint);

  return value ? [...others, fingerprint] : others;
};
