export type PatchFile = {
  path: string;
  from?: string;
  added: number;
  removed: number;
  binary: boolean;
  untracked?: boolean;
  patch?: string;
};

const unquoted = (path: string) => path.replace(/^"(.*)"$/, '$1');

// oxlint-disable-next-line visor/comments -- Git's patch format
// Its a/ and b/ names can hold spaces, so the plain lines below the header say the path when there.
const pathIn = (lines: readonly string[], prefix: string) => {
  const line = lines.find((each) => each.startsWith(prefix))?.slice(prefix.length);

  return line === undefined || line === '/dev/null' ? undefined : unquoted(line);
};

const patchFile = (patch: string): PatchFile => {
  const lines = patch.split('\n');
  const start = lines.findIndex((line) => line.startsWith('@@'));
  const header = start < 0 ? lines : lines.slice(0, start);
  const body = start < 0 ? [] : lines.slice(start);
  const from = pathIn(header, 'rename from ');

  const path =
    pathIn(header, '+++ b/') ??
    pathIn(header, 'rename to ') ??
    pathIn(header, '--- a/') ??
    / b\/(.+)$/.exec(lines[0] ?? '')?.[1] ??
    '';

  return {
    path,
    ...(from ? { from } : {}),
    added: body.filter((line) => line.startsWith('+')).length,
    removed: body.filter((line) => line.startsWith('-')).length,
    binary: header.some((line) => /^(Binary files|GIT binary patch)/.test(line)),
    patch,
  };
};

export const patchFiles = (patch: string): PatchFile[] =>
  patch
    .split(/^(?=diff --git )/m)
    .filter((part) => part.startsWith('diff --git '))
    .map(patchFile);
