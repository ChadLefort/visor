import type { FileDiffMetadata } from '@pierre/diffs';
import { hashText } from '@visor/editor/code-view/hash-text';

const TEST_FILE =
  /(^|\/)(__tests__|__mocks__|tests?|specs?|e2e)\/|\.(test|spec|e2e)\.[^/]+$|_test\.\w+$/;

// Tests and specs start collapsed; the change they cover usually leads the review.
export const isTestFile = (name: string) => TEST_FILE.test(name);

// Like GitHub, a viewed mark belongs to one version of a file's change and clears when it changes.
export const fileFingerprint = (file: FileDiffMetadata) =>
  file.newObjectId || file.prevObjectId
    ? `${file.name}:${file.prevObjectId ?? ''}..${file.newObjectId ?? ''}`
    : `${file.name}:${hashText([...file.deletionLines, '\0', ...file.additionLines].join('\n')).toString(36)}`;
