// oxlint-disable-next-line visor/comments -- Electrobun 2.0.6 and 2.0.8 have no setting for this switch
/**
 * Electrobun starts WebView2 with this switch, which lets any page read any other site and an
 * artifact read the page around it. WebView2 takes the switches as one UTF-16 text; the 8-bit copy in
 * the same file is for CEF, which Visor doesn't bundle.
 */
const SWITCH = '--disable-web-security';

const FOUND = Buffer.from(SWITCH, 'utf16le');
const SPACES = Buffer.from(' '.repeat(SWITCH.length), 'utf16le');

export const withWebSecurity = (library: Uint8Array) => {
  const bytes = Buffer.from(library);
  const at = bytes.indexOf(FOUND);

  if (at < 0 || bytes.includes(FOUND, at + 1)) {
    throw new Error(
      `libNativeWrapper.dll should hold ${SWITCH} exactly once. Read how this Electrobun starts WebView2 before changing this.`,
    );
  }

  SPACES.copy(bytes, at);

  return bytes;
};
