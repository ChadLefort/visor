import type { FileDiffMetadata } from '@pierre/diffs';
import { fnv1a } from '@visor/shared/hashing/fnv1a';

const TEST_FILE =
  /(^|\/)(__tests__|__mocks__|tests?|specs?|e2e)\/|\.(test|spec|e2e)\.[^/]+$|_test\.\w+$/;

export const isTestFile = (name: string) => TEST_FILE.test(name);

// Like GitHub, a viewed mark belongs to one version of a file's change and clears when it changes.
export const fileFingerprint = (file: FileDiffMetadata) =>
  file.newObjectId || file.prevObjectId
    ? `${file.name}:${file.prevObjectId ?? ''}..${file.newObjectId ?? ''}`
    : `${file.name}:${fnv1a([...file.deletionLines, '\0', ...file.additionLines].join('\n')).toString(36)}`;
