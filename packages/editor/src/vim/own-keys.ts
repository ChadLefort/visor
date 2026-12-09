// oxlint-disable-next-line visor/comments -- no keyboard sends Private Use Area characters
// The start of the Private Use Area, which no keyboard types, so these never clash with real keys.
const FIRST_KEY = 0xe0_00;

const keys = new Map<string, string>();

export const ownVimKey = (name: string) => {
  const known = keys.get(name);

  if (known) return known;

  const key = String.fromCharCode(FIRST_KEY + keys.size);

  keys.set(name, key);

  return key;
};
