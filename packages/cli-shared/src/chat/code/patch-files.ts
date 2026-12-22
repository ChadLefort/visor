import { fileFingerprint } from '@visor/shared/code/viewed-files';

export type PatchFile = {
  path: string;
  from?: string;
  added: number;
  removed: number;
  binary: boolean;
  untracked?: boolean;
  patch?: string;
  fingerprint?: string;
};

const ESCAPES: Record<string, string> = {
  a: '\u0007',
  b: '\b',
  t: '\t',
  n: '\n',
  v: '\v',
  f: '\f',
  r: '\r',
};

const PIECES = /\\([0-7]{3})|\\(.)|([^\\]+)/gs;

const nameOf = (written: string) => {
  const quoted = /^"(.*)"$/s.exec(written)?.[1];

  if (quoted === undefined) return written;

  const encoder = new TextEncoder();

  const bytes = [...quoted.matchAll(PIECES)].flatMap(([, octal, escaped = '', plain = '']) =>
    octal
      ? [Number.parseInt(octal, 8)]
      : [...encoder.encode(ESCAPES[escaped] ?? (escaped || plain))],
  );

  return new TextDecoder().decode(new Uint8Array(bytes));
};

const nameAfter = (lines: readonly string[], start: string) => {
  const line = lines.find((each) => each.startsWith(start));

  return line === undefined ? undefined : nameOf(line.slice(start.length).replace(/\t$/, ''));
};

const sideName = (lines: readonly string[], start: string) => {
  const name = nameAfter(lines, start);

  return name === '/dev/null' ? undefined : name?.slice(2);
};

// oxlint-disable-next-line visor/comments -- Git's patch format
// Without a rename both names on this line are the same path, so the second is its second half.
const headerName = (line: string) => {
  const names = line.slice('diff --git '.length);

  return nameOf(names.slice((names.length + 1) / 2)).slice(2);
};

const OBJECT_IDS = /^index (\w+)\.\.(\w+)/m;

const sideLines = (body: readonly string[], sign: '-' | '+') =>
  body.filter((line) => line.startsWith(' ') || line.startsWith(sign)).map((line) => line.slice(1));

const patchFile = (patch: string): PatchFile => {
  const lines = patch.split('\n');
  const start = lines.findIndex((line) => line.startsWith('@@'));
  const header = start < 0 ? lines : lines.slice(0, start);
  const body = start < 0 ? [] : lines.slice(start);
  const from = nameAfter(header, 'rename from ');

  const path =
    sideName(header, '+++ ') ??
    nameAfter(header, 'rename to ') ??
    sideName(header, '--- ') ??
    headerName(lines[0] ?? '');

  const [, prevObjectId, newObjectId] = OBJECT_IDS.exec(header.join('\n')) ?? [];

  return {
    path,
    ...(from ? { from } : {}),
    added: body.filter((line) => line.startsWith('+')).length,
    removed: body.filter((line) => line.startsWith('-')).length,
    binary: header.some((line) => /^(Binary files|GIT binary patch)/.test(line)),
    patch,
    fingerprint: fileFingerprint({
      name: path,
      prevObjectId,
      newObjectId,
      deletionLines: sideLines(body, '-'),
      additionLines: sideLines(body, '+'),
    }),
  };
};

export const patchFiles = (patch: string): PatchFile[] =>
  patch
    .split(/^(?=diff --git )/m)
    .filter((part) => part.startsWith('diff --git '))
    .map(patchFile);
