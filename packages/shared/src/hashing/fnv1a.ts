// oxlint-disable-next-line visor/comments -- UTF-16 units would split emoji surrogates
/** 32-bit FNV-1a over the text's code points, so two different emoji hash apart. */
export const fnv1a = (text: string, seed = 0x81_1c_9d_c5) => {
  let hash = seed;

  for (const character of text) {
    hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01_00_01_93);
  }

  return hash >>> 0;
};
