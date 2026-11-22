/** FNV-1a, so a key or id changes with what it stands for without spelling out its contents. */
export const signature = (text: string) =>
  (
    [...text].reduce(
      (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 0x01000193),
      0x811c9dc5,
    ) >>> 0
  ).toString(36);
