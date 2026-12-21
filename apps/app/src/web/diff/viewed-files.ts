import type { FileDiffMetadata } from '@pierre/diffs';
import { isTestFile, viewedFileFingerprint } from '@visor/shared/git/viewed-files';

export { isTestFile };

<<<<<<< HEAD
export const isTestFile = (name: string) => TEST_FILE.test(name);
||||||| parent of b279c13b (Web and editor changes the native app leans on)
export const isTestFile = (name: string) => TEST_FILE.test(name);

// Like GitHub, a viewed mark belongs to one version of a file's change and clears when it changes.
export const fileFingerprint = (file: FileDiffMetadata) =>
  file.newObjectId || file.prevObjectId
    ? `${file.name}:${file.prevObjectId ?? ''}..${file.newObjectId ?? ''}`
    : `${file.name}:${fnv1a([...file.deletionLines, '\0', ...file.additionLines].join('\n')).toString(36)}`;
=======
export const fileFingerprint = (file: FileDiffMetadata) => viewedFileFingerprint(file);
>>>>>>> b279c13b (Web and editor changes the native app leans on)