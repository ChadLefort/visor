const LINE = /^([0-9a-f]{64}) {2}(.+)$/m;

// oxlint-disable-next-line visor/comments -- sha256sum and shasum skip lines that start with #
// The terminal downloads name their commit on a first line of its own.
export const listedChecksum = (text: string, file: string) => {
  const [, digest, name] = LINE.exec(text) ?? [];

  return name === file ? digest : undefined;
};
