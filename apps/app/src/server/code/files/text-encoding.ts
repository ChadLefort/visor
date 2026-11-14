export const BINARY_SNIFF_BYTES = 8000;

export const NOT_UTF8 = 'This file is not UTF-8 text, so Visor can only show it.';
export const BINARY_FILE = 'This looks like a binary file, so it is not shown.';

/** What to decode a file with, and what to call it if that isn't UTF-8. */
export type FileEncoding = { label: string; name?: string };

export const UTF8: FileEncoding = { label: 'utf-8' };
export const WINDOWS_1252: FileEncoding = { label: 'windows-1252', name: 'Windows-1252' };

/** A byte order mark says what a file is, and UTF-16 is full of NULs that would pass for binary. */
export const markedEncoding = (bytes: Uint8Array): FileEncoding | undefined => {
  // UTF-32's little-endian mark starts the same way, and nothing here reads that.
  if (bytes[0] === 0xff && bytes[1] === 0xfe && (bytes[2] !== 0 || bytes[3] !== 0))
    return { label: 'utf-16le', name: 'UTF-16 LE' };

  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { label: 'utf-16be', name: 'UTF-16 BE' };
};

export const strictUtf8 = (bytes: Uint8Array) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Binary or malformed UTF-8 is not editable text.

    return undefined;
  }
};

/**
 * A whole file's text, or nothing if it looks binary. Anything that isn't UTF-8 and has no NULs is
 * taken for Windows-1252, which any byte can be and which covers Latin-1's letters.
 */
export const decodeFileText = (bytes: Uint8Array) => {
  const marked = markedEncoding(bytes);

  if (marked) return { text: new TextDecoder(marked.label).decode(bytes), encoding: marked.name };

  if (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return undefined;

  const text = strictUtf8(bytes);

  if (text !== undefined) return { text };

  if (bytes.includes(0)) return undefined;

  return {
    text: new TextDecoder(WINDOWS_1252.label).decode(bytes),
    encoding: WINDOWS_1252.name,
  };
};
