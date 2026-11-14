// FNV-1a, enough to tell versions of a change apart.
export const hashText = (text: string) => {
  let value = 0x811c9dc5;

  for (let index = 0; index < text.length; index += 1)
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);

  return value >>> 0;
};
