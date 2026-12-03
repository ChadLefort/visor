import type { GitPill } from '@visor/shared/git/git';

const ORDER: Record<GitPill['kind'], number> = { head: 0, branch: 1, remote: 2, tag: 3 };

const SHOWN = 2;

export const rowPills = (pills: readonly GitPill[]) => {
  const ordered = pills.toSorted((a, b) => ORDER[a.kind] - ORDER[b.kind]);

  return { shown: ordered.slice(0, SHOWN), rest: ordered.slice(SHOWN) };
};

export const middleOut = (name: string, max = 24) => {
  if (name.length <= max) return name;

  const head = Math.ceil((max - 1) / 2);

  return `${name.slice(0, head)}…${name.slice(name.length - (max - 1 - head))}`;
};
