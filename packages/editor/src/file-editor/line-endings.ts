import type { Text } from '@codemirror/state';

export const usesCrlf = (text: string) => text.includes('\r\n');

// oxlint-disable-next-line visor/comments
// CodeMirror holds lines without their endings.
export const fileText = (doc: Text, crlf?: boolean) =>
  doc.sliceString(0, doc.length, crlf ? '\r\n' : '\n');

export const hasMixedEndings = (text: string) => {
  const crlf = text.includes('\r\n');
  const lf = /(?<!\r)\n/.test(text);
  const cr = /\r(?!\n)/.test(text);

  return cr || (crlf && lf);
};
