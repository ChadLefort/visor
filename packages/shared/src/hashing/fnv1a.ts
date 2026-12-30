// oxlint-disable-next-line visor/comments -- 32-bit FNV-1a over code points, so two different emoji hash apart; UTF-16 units would split their surrogates
export const fnv1a = (text: string, seed = 0x81_1c_9d_c5) => {
  let hash = seed;

  for (const character of text) {
    hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01_00_01_93);
  }

  return hash >>> 0;
};
