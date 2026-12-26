export type PaneAxis = 'row' | 'column';

export type PaneSide = 'left' | 'right' | 'up' | 'down';

export type PaneSplit = {
  axis: PaneAxis;
  children: readonly PaneNode[];
  shares: readonly number[];
};

export type PaneNode = string | PaneSplit;

export const axisOf = (side: PaneSide): PaneAxis =>
  side === 'left' || side === 'right' ? 'row' : 'column';

const leads = (side: PaneSide) => side === 'left' || side === 'up';

const OPPOSITE = { left: 'right', right: 'left', up: 'down', down: 'up' } as const;

export const opposite = (side: PaneSide): PaneSide => OPPOSITE[side];

export const leaves = (node: PaneNode): string[] =>
  typeof node === 'string' ? [node] : node.children.flatMap(leaves);

const rounded = (share: number) => Math.round(share * 1_000_000) / 1_000_000;

export const normalized = (node: PaneNode): PaneNode => {
  if (typeof node === 'string') return node;

  const { axis, children, shares } = node;

  const usable =
    shares.length === children.length &&
    shares.every((share) => share > 0 && Number.isFinite(share));

  const flat = children.flatMap((child, index) => {
    const own = usable ? (shares[index] ?? 1) : 1;
    const inner = normalized(child);

    return typeof inner !== 'string' && inner.axis === axis
      ? inner.children.map((node, at) => ({ node, share: (inner.shares[at] ?? 0) * own }))
      : [{ node: inner, share: own }];
  });

  const [first] = flat;

  if (first && flat.length === 1) return first.node;

  const total = flat.reduce((sum, { share }) => sum + share, 0);

  return {
    axis,
    children: flat.map(({ node }) => node),
    shares: flat.map(({ share }) => rounded(share / total)),
  };
};

const pair = (side: PaneSide, node: PaneNode, added: string, share: number): PaneSplit => ({
  axis: axisOf(side),
  children: leads(side) ? [added, node] : [node, added],
  shares: leads(side) ? [share, 1 - share] : [1 - share, share],
});

export const insertBeside = (
  node: PaneNode,
  added: string,
  target: string,
  side: PaneSide,
): PaneNode => {
  if (typeof node === 'string') return node === target ? pair(side, node, added, 1 / 2) : node;

  const index = node.axis === axisOf(side) ? node.children.indexOf(target) : -1;

  if (index < 0) {
    return {
      ...node,
      children: node.children.map((child) => insertBeside(child, added, target, side)),
    };
  }

  const half = (node.shares[index] ?? 0) / 2;
  const at = leads(side) ? index : index + 1;

  return {
    ...node,
    children: node.children.toSpliced(at, 0, added),
    shares: node.shares.with(index, half).toSpliced(at, 0, half),
  };
};

export const insertAlong = (node: PaneNode, added: string, side: PaneSide): PaneNode => {
  if (typeof node === 'string' || node.axis !== axisOf(side)) {
    return pair(side, node, added, 1 / 3);
  }

  const share = 1 / (node.children.length + 1);
  const rest = node.shares.map((each) => each * (1 - share));
  const at = leads(side) ? 0 : node.children.length;

  return {
    ...node,
    children: node.children.toSpliced(at, 0, added),
    shares: rest.toSpliced(at, 0, share),
  };
};

export const removed = (node: PaneNode, pane: string): PaneNode | undefined => {
  if (typeof node === 'string') return node === pane ? undefined : node;

  const kept = node.children.flatMap((child, index) => {
    const rest = removed(child, pane);

    return rest === undefined ? [] : [{ node: rest, share: node.shares[index] ?? 0 }];
  });

  if (!kept.length) return undefined;

  return {
    axis: node.axis,
    children: kept.map(({ node }) => node),
    shares: kept.map(({ share }) => share),
  };
};

export const renamed = (node: PaneNode, names: Readonly<Record<string, string>>): PaneNode => {
  if (typeof node === 'string') return names[node] ?? node;

  return { ...node, children: node.children.map((child) => renamed(child, names)) };
};

export const sharesAt = (
  node: PaneNode,
  path: readonly number[],
  change: (shares: readonly number[]) => readonly number[],
): PaneNode => {
  if (typeof node === 'string') return node;

  const [step, ...rest] = path;

  if (step === undefined) return { ...node, shares: change(node.shares) };

  const child = node.children[step];

  if (child === undefined) return node;

  return { ...node, children: node.children.with(step, sharesAt(child, rest, change)) };
};

export const evened = (node: PaneNode): PaneNode => {
  if (typeof node === 'string') return node;

  const share = 1 / node.children.length;

  return { ...node, children: node.children.map(evened), shares: node.children.map(() => share) };
};

export const leastAlong = (node: PaneNode, axis: PaneAxis, gap: number, pane: number): number => {
  if (typeof node === 'string') return pane;

  const each = node.children.map((child) => leastAlong(child, axis, gap, pane));

  return node.axis === axis
    ? each.reduce((sum, least) => sum + least, 0) + gap * (node.children.length - 1)
    : Math.max(...each);
};

export const tidy = (node: PaneNode): boolean => {
  if (typeof node === 'string') return true;

  const { axis, children, shares } = node;
  const total = shares.reduce((sum, share) => sum + share, 0);

  return (
    children.length > 1 &&
    shares.length === children.length &&
    shares.every((share) => share > 0) &&
    Math.abs(total - 1) < 0.00001 &&
    children.every((child) => (typeof child === 'string' || child.axis !== axis) && tidy(child))
  );
};
