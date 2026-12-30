const LINE = /^([0-9a-f]{64}) {2}(.+)$/m;

// oxlint-disable-next-line visor/comments -- the terminal downloads name their commit on a first line starting with #, which sha256sum and shasum skip
export const listedChecksum = (text: string, file: string) => {
  const [, digest, name] = LINE.exec(text) ?? [];

  return name === file ? digest : undefined;
};
