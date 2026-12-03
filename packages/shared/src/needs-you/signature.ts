/** FNV-1a, so a key or id changes with what it stands for without spelling out its contents. */
export const signature = (text: string) =>
  (
    Array.from(text).reduce(
      (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 0x01_00_01_93),
      0x81_1c_9d_c5,
    ) >>> 0
  ).toString(36);
