import type { Text } from '@codemirror/state';

export const usesCrlf = (text: string) => text.includes('\r\n');

/** The document as it's written, since CodeMirror holds lines without their endings. */
export const fileText = (doc: Text, crlf?: boolean) =>
  doc.sliceString(0, doc.length, crlf ? '\r\n' : '\n');

/**
 * Whether saving would change a file's line endings. The editor holds lines without their endings
 * and writes back `\n` or `\r\n`, which would change every line of any other kind.
 */
export const hasMixedEndings = (text: string) => {
  const crlf = /\r\n/.test(text);
  const lf = /(?<!\r)\n/.test(text);
  const cr = /\r(?!\n)/.test(text);

  return cr || (crlf && lf);
};
