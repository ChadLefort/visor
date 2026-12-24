const TRAILING = /[.,:;!?*_~'"]+$/;

const OPENERS = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
]);

const count = (text: string, character: string) => text.split(character).length - 1;

// oxlint-disable-next-line visor/comments -- how GitHub links bare addresses
// Like GitHub, punctuation ending a sentence isn't part of the URL, and a closing bracket is only
// when the URL opened one.
export const trimUrl = (url: string) => {
  let trimmed = url.replace(TRAILING, '');

  for (;;) {
    const closer = trimmed.at(-1) ?? '';
    const opener = OPENERS.get(closer);

    if (!opener || count(trimmed, opener) >= count(trimmed, closer)) return trimmed;

    trimmed = trimmed.slice(0, -1).replace(TRAILING, '');
  }
};
