import type { GitPill } from '@visor/shared/git';

const ORDER: Record<GitPill['kind'], number> = { head: 0, branch: 1, remote: 2, tag: 3 };

/** The most labels a graph row shows; the rest go behind "+N". */
const SHOWN = 2;

/**
 * A row's labels in the order the iPhone shows them, HEAD, then local branches, then remote ones,
 * then tags, cut to the first two with the rest named for "+N".
 */
export const rowPills = (pills: readonly GitPill[]) => {
  const ordered = pills.toSorted((a, b) => ORDER[a.kind] - ORDER[b.kind]);

  return { shown: ordered.slice(0, SHOWN), rest: ordered.slice(SHOWN) };
};

/** A long name with its middle left out, so a branch's ticket key and its end both still show. */
export const middleOut = (name: string, max = 24) => {
  if (name.length <= max) return name;

  const head = Math.ceil((max - 1) / 2);

  return `${name.slice(0, head)}…${name.slice(name.length - (max - 1 - head))}`;
};
