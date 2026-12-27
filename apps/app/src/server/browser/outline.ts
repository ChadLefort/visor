import type { SnapshotItem } from './snapshot';

export type OutlineLine = { depth: number; text: string; run?: number; head?: true };

type Branch = { item: SnapshotItem; children: Branch[] };

const DIALOGS = new Set(['dialog', 'alertdialog']);
const TABLES = new Set(['table', 'grid', 'treegrid']);
const CELLS = new Set(['cell', 'gridcell', 'columnheader', 'rowheader']);

const WRAPPERS = new Set(['listitem', 'cell', 'gridcell', 'row', 'article', 'list', 'group']);

const branches = (items: readonly SnapshotItem[]) => {
  const roots: Branch[] = [];
  const open: Branch[] = [];

  for (const item of items) {
    const branch = { item, children: [] };

    while (open.length && (open.at(-1)?.item.depth ?? 0) >= item.depth) open.pop();

    (open.at(-1)?.children ?? roots).push(branch);
    open.push(branch);
  }

  return roots;
};

const label = ({ role, name }: SnapshotItem) => (name ? `${role} ${JSON.stringify(name)}` : role);

const shown = (item: SnapshotItem, numbered = item.control) =>
  [label(item), ...(numbered && item.ref ? [`[${item.ref}]`] : []), ...item.flags].join(' ');

const leavesOf = (branch: Branch): SnapshotItem[] => [
  ...(branch.item.control || branch.item.role === 'text' || !branch.children.length
    ? [branch.item]
    : []),
  ...branch.children.flatMap(leavesOf),
];

type Cell = { text: string; controls: SnapshotItem[] };

const readCell = (cell: Branch): Cell => {
  const inside = cell.children.flatMap(leavesOf);
  const held = inside.filter((item) => item.control);

  const controls = cell.item.control
    ? [cell.item, ...held.filter((item) => item.name !== cell.item.name)]
    : held;

  const text = [cell.item, ...inside]
    .filter((item) => !item.control && item.name)
    .map((item) => item.name)
    .join(' ');

  return { text, controls };
};

const holdsTable = ({ item, children }: Branch): boolean =>
  TABLES.has(item.role) || item.role === 'row' || children.some(holdsTable);

const isPlainRow = ({ item, children }: Branch) =>
  item.role === 'row' &&
  children.length > 0 &&
  children.every((cell) => CELLS.has(cell.item.role) && !cell.children.some(holdsTable));

const mostCommon = (values: readonly string[]) => {
  const counts = new Map<string, number>();

  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);

  return [...counts].reduce<[string, number]>(
    (most, next) => (next[1] > most[1] ? next : most),
    ['', 0],
  );
};

type Column = {
  repeated: string;
  kind?: string;
};

const MOST = 0.6;

const sameControls = ({ text, controls }: Cell) => (text ? '' : controls.map(label).join(', '));

const readColumn = (cells: readonly Cell[]): Column => {
  const [repeated, times] = mostCommon(cells.map(sameControls));

  if (repeated && times > 1 && times >= cells.length * MOST) return { repeated };

  const kinds = cells.map(({ text, controls }) =>
    !text && controls.length === 1 && controls[0]?.name ? controls[0].role : '',
  );

  const [kind, matching] = mostCommon(kinds);

  return { repeated: '', ...(kind && matching === cells.length ? { kind } : {}) };
};

// oxlint-disable-next-line visor/comments -- the page's own words are untrusted
// Text in a row isn't quoted, so it can't hold what separates cells or numbers an element.
const cellText = (value: string) =>
  value.replaceAll('|', '¦').replaceAll(/\[((?:ref=)?e\d+)\]/g, '($1)');

const cellShown = (cell: Cell, column: Column) => {
  if (column.repeated && sameControls(cell) === column.repeated) {
    return cell.controls
      .filter((item) => item.flags.length)
      .map((item) => shown(item))
      .join(', ');
  }

  if (column.kind) {
    return [cellText(cell.controls[0]?.name ?? ''), ...(cell.controls[0]?.flags ?? [])].join(' ');
  }

  return [cellText(cell.text), ...cell.controls.map((item) => shown(item))]
    .filter(Boolean)
    .join(' ');
};

const rowText = (cells: readonly string[], flags: readonly string[]) => {
  const last = cells.findLastIndex(Boolean);

  return ['|', cells.slice(0, last + 1).join(' | '), ...flags].filter(Boolean).join(' ');
};

const isHeading = (row: Branch) =>
  row.children.every((cell) => cell.item.role === 'columnheader') &&
  row.children.every((cell) => !readCell(cell).controls.some((item) => item.flags.length));

const LEAST_ROWS = 3;

class Outline {
  readonly lines: OutlineLine[] = [];
  #runs = 0;

  #table(branch: Branch, depth: number) {
    const rows = branch.children.filter(({ item }) => item.role === 'row');
    const [first] = rows;
    const heading = first && isHeading(first) ? first : undefined;
    const body = heading ? rows.slice(1) : rows;

    const nested = branch.children.some(
      ({ item, children }) => item.role !== 'row' && children.length,
    );

    if (body.length < LEAST_ROWS || nested || !rows.every(isPlainRow)) return false;

    const width = Math.max(...rows.map((row) => row.children.length));
    const cells = body.map((row) => row.children.map(readCell));
    const missing: Cell = { text: '', controls: [] };

    const columns = Array.from({ length: width }, (_, at) =>
      readColumn(cells.map((row) => row[at] ?? missing)),
    );

    const repeated = columns.map((column) => column.repeated).filter(Boolean);

    this.lines.push({
      depth,
      text: `- ${shown(branch.item)}, ${body.length} rows${repeated.length ? `, each with ${repeated.join(', ')}` : ''}`,
      head: true,
    });

    for (const { item } of branch.children) {
      if (item.role !== 'row') this.lines.push({ depth: depth + 1, text: `- ${shown(item)}` });
    }

    const names = heading?.children.map((cell) => {
      const { text, controls } = readCell(cell);

      return cellText(text || controls.map(({ name }) => name).join(' '));
    });

    if (names ?? columns.some(({ kind }) => kind)) {
      this.lines.push({
        depth: depth + 1,
        text: rowText(
          columns.map(({ kind }, at) =>
            [names?.[at] || (names ? '' : `column ${at + 1}`), ...(kind ? [`(${kind})`] : [])]
              .filter(Boolean)
              .join(' '),
          ),
          [],
        ),
        head: true,
      });
    }

    const run = ++this.#runs;

    body.forEach((row, index) => {
      this.lines.push({
        depth: depth + 1,
        text: rowText(
          columns.map((column, at) => cellShown(cells[index]?.[at] ?? missing, column)),
          row.item.flags,
        ),
        run,
      });
    });

    return true;
  }

  #entry({ item, children }: Branch, depth: number, run?: number) {
    if (item.role !== 'listitem' || item.name || children.length < 2) return false;

    if (children.some((child) => child.children.length > 0)) return false;

    this.lines.push({
      depth,
      text: `- ${shown(item)}: ${children
        .map((child) =>
          child.item.role === 'text' ? JSON.stringify(child.item.name) : shown(child.item),
        )
        .join(', ')}`,
      run,
    });

    return true;
  }

  write(branch: Branch, depth: number, run?: number) {
    const { item, children } = branch;

    if (TABLES.has(item.role) && this.#table(branch, depth)) return;

    if (this.#entry(branch, depth, run)) return;

    if (WRAPPERS.has(item.role) && !item.name && !item.control && !item.flags.length) {
      if (children.length < 2) {
        for (const child of children) this.write(child, depth, run);

        return;
      }
    }

    this.lines.push({ depth, text: `- ${shown(item)}`, run });
    this.all(children, depth + 1, run);
  }

  all(children: readonly Branch[], depth: number, run?: number) {
    const said = new Set(
      children.filter(({ item }) => item.control && item.name).map(({ item }) => item.name),
    );

    const kinds = new Map<string, number>();

    for (const { item } of children) kinds.set(item.role, (kinds.get(item.role) ?? 0) + 1);

    const repeating = new Map(
      [...kinds].filter(([, times]) => times >= 10).map(([role]) => [role, ++this.#runs]),
    );

    for (const child of children) {
      // oxlint-disable-next-line visor/comments -- Chrome's tree says a label twice
      // A field's label is its name too.
      if (child.item.role === 'text' && said.has(child.item.name)) continue;

      this.write(child, depth, run ?? repeating.get(child.item.role));
    }
  }
}

const takeDialogs = (found: Branch[], into: Branch[]): Branch[] =>
  found.flatMap((branch) => {
    if (DIALOGS.has(branch.item.role)) {
      into.push(branch);

      return [];
    }

    return [{ item: branch.item, children: takeDialogs(branch.children, into) }];
  });

const onlyControls = (found: Branch[]): Branch[] =>
  found.flatMap((branch) => {
    const { item, children } = branch;

    if (TABLES.has(item.role)) return [branch];

    const inside = onlyControls(children);

    return item.control || DIALOGS.has(item.role) ? [{ item, children: inside }] : inside;
  });

export const outline = (items: readonly SnapshotItem[], { interactive = false } = {}) => {
  const dialogs: Branch[] = [];
  const rest = takeDialogs(branches(items), dialogs);
  const all = [...dialogs, ...rest];
  const written = new Outline();

  written.all(interactive ? onlyControls(all) : all, 0);

  return written.lines;
};

const written = ({ depth, text }: OutlineLine) => `${'  '.repeat(depth)}${text}`;

export const linesWith = (lines: readonly OutlineLine[], find: string) => {
  const wanted = find.toLowerCase();
  const kept = new Set<number>();
  const above: number[] = [];
  let inside = Number.POSITIVE_INFINITY;

  lines.forEach((line, at) => {
    while (above.length && (lines[above.at(-1) ?? 0]?.depth ?? 0) >= line.depth) above.pop();

    if (line.depth <= inside) inside = Number.POSITIVE_INFINITY;

    if (inside !== Number.POSITIVE_INFINITY) kept.add(at);
    else if (line.text.toLowerCase().includes(wanted)) {
      for (const outer of above) kept.add(outer);

      const names = above.at(-1);

      if (line.run !== undefined && names !== undefined && lines[names + 1]?.head) {
        kept.add(names + 1);
      }

      kept.add(at);
      inside = line.depth;
    }

    above.push(at);
  });

  return lines.filter((_, at) => kept.has(at));
};

const LEAST_SHOWN = 10;

const NOTE_CHARS = 160;

const entriesOf = (lines: readonly OutlineLine[], run: number) => {
  const depth = lines.find((line) => line.run === run)?.depth ?? 0;
  const sizes: number[] = [];
  let inside = false;

  const entries = lines.map((line) => {
    if (line.depth <= depth) inside = line.run === run;

    if (!inside) return undefined;

    if (line.depth === depth) sizes.push(0);

    const entry = sizes.length - 1;

    sizes[entry] = (sizes[entry] ?? 0) + written(line).length + 1;

    return entry;
  });

  return { depth, sizes, entries };
};

const foldRun = (lines: readonly OutlineLine[], run: number, over: number): OutlineLine[] => {
  const { depth, sizes, entries } = entriesOf(lines, run);
  const last = sizes.length - 1;
  let spare = over + NOTE_CHARS;
  let from = last;

  while (from > LEAST_SHOWN && spare > 0) {
    from -= 1;
    spare -= sizes[from] ?? 0;
  }

  if (from >= last) return [...lines];

  const note = {
    depth,
    text: `... ${last - from} more like these, numbers ${from + 1} to ${last}, not shown: snapshot with find to look through them`,
  };

  const noted = entries.indexOf(from);

  return lines.flatMap((line, at) => {
    const entry = entries[at];
    const hidden = entry !== undefined && entry >= from && entry < last;

    return [...(at === noted ? [note] : []), ...(hidden ? [] : [line])];
  });
};

const sizeOf = (lines: readonly OutlineLine[]) =>
  lines.reduce((size, line) => size + written(line).length + 1, 0);

const HEAD = 0.8;

const cutMiddle = (lines: readonly OutlineLine[], most: number): OutlineLine[] => {
  const limit = most - NOTE_CHARS;
  let head = 0;
  let size = 0;

  while (head < lines.length && size < limit * HEAD) {
    size += sizeOf(lines.slice(head, head + 1));
    head += 1;
  }

  let tail = lines.length;

  while (tail > head && size < limit) {
    tail -= 1;
    size += sizeOf(lines.slice(tail, tail + 1));
  }

  if (tail <= head) return [...lines];

  return [
    ...lines.slice(0, head),
    {
      depth: 0,
      text: `... ${tail - head} lines not shown here: snapshot with find, or within one element, to see them`,
    },
    ...lines.slice(tail),
  ];
};

export const folded = (lines: readonly OutlineLine[], limit: number) => {
  let kept = [...lines];
  const done = new Set<number>();

  for (;;) {
    const over = sizeOf(kept) - limit;

    if (over <= 0) break;

    const sizes = new Map<number, number>();

    for (const line of kept) {
      if (line.run === undefined || done.has(line.run)) continue;

      sizes.set(line.run, (sizes.get(line.run) ?? 0) + written(line).length + 1);
    }

    const [longest] = [...sizes].sort((a, b) => b[1] - a[1]);

    if (!longest) {
      kept = cutMiddle(kept, limit);
      break;
    }

    done.add(longest[0]);
    kept = foldRun(kept, longest[0], over);
  }

  return kept.map(written);
};

export const wholeText = (lines: readonly OutlineLine[]) => lines.map(written);

const changedLines = (previous: readonly string[], current: readonly string[]) => {
  const counts = new Map<string, number>();

  for (const line of previous) counts.set(line, (counts.get(line) ?? 0) + 1);

  const added = current.filter((line) => {
    const left = counts.get(line) ?? 0;

    if (left) counts.set(line, left - 1);

    return !left;
  });

  const removed = previous.filter((line) => {
    const left = counts.get(line) ?? 0;

    if (left) counts.set(line, left - 1);

    return left > 0;
  });

  return { added, removed };
};

const some = (lines: readonly string[], most: number) =>
  lines.length > most ? [...lines.slice(0, most), `... and ${lines.length - most} more`] : lines;

const MOVED_SHOWN = 3;

export const changesIn = (
  previous: readonly string[],
  current: readonly string[],
  { added: mostAdded, removed: mostRemoved }: { added: number; removed: number },
): string[] => {
  const { added, removed } = changedLines(previous, current);

  if (added.length || removed.length) {
    return [
      ...(added.length ? ['added:', ...some(added, mostAdded)] : []),
      ...(removed.length ? ['removed:', ...some(removed, mostRemoved)] : []),
    ];
  }

  const moved = current.findIndex((line, at) => line !== previous[at]);

  return moved === -1
    ? []
    : ['the order changed, and now goes:', ...current.slice(moved, moved + MOVED_SHOWN)];
};
