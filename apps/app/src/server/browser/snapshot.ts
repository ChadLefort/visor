import { record } from './cdp';

type AxNode = Record<string, unknown>;

type Scrub = (value: string) => string;

/**
 * A page's element numbers, kept while its document lives so `e12` means the same element in every
 * snapshot. They come from one counter for every page and scope, so a number never names two elements.
 */
export type Numbering = {
  loaderId: string;
  counter: { next: number };
  byBackend: Map<number, string>;
  /** The last snapshot's lines and which view they show, for `changes`. */
  lines?: string[];
  view?: string;
};

export type Snapshot = { lines: string[]; handles: Map<string, number>; truncated: boolean };

export const MAX_LINES = 400;

// What one text line and the whole snapshot may hold, however the page splits its text.
const MAX_TEXT = 300;
const MAX_CHARS = 60_000;

// Chrome's own text layout and list bullets repeat what their parents say.
const SKIPPED = new Set(['InlineTextBox', 'LineBreak', 'ListMarker']);

const INTERACTIVE = new Set([
  'button',
  'checkbox',
  'combobox',
  'link',
  'listbox',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'treeitem',
]);

// Unnamed elements that still give a page its shape. Other unnamed wrappers are left out and
// their children move up a level.
const STRUCTURE = new Set([
  'alertdialog',
  'article',
  'banner',
  'cell',
  'columnheader',
  'complementary',
  'contentinfo',
  'dialog',
  'form',
  'grid',
  'heading',
  'list',
  'main',
  'menu',
  'menubar',
  'navigation',
  'row',
  'rowheader',
  'search',
  'table',
  'tablist',
  'tabpanel',
  'toolbar',
  'tree',
]);

// Rows and cells take clicks often enough to number, as React tables and lists do.
const CLICKABLE = new Set(['cell', 'gridcell', 'row', 'listitem', 'image', 'heading']);

// Containers named after their own text, which their children then say again.
const CONTAINERS = new Set(['cell', 'gridcell', 'row', 'listitem']);

const STATES = ['checked', 'pressed', 'expanded', 'selected', 'disabled', 'required'] as const;

const valueOf = (field: unknown) =>
  field && typeof field === 'object' ? record(field).value : undefined;

const properties = (ax: AxNode) => {
  const found = new Map<string, unknown>();

  if (!Array.isArray(ax.properties)) return found;

  for (const property of ax.properties) {
    const item = record(property);

    if (typeof item.name === 'string') found.set(item.name, valueOf(item.value) ?? item.value);
  }

  return found;
};

const flags = (role: string, props: Map<string, unknown>) => {
  const level = props.get('level');
  const shown = role === 'heading' && typeof level === 'number' ? [`level=${level}`] : [];

  for (const state of STATES) {
    const value = props.get(state);

    if (value === true || value === 'true') shown.push(state);
    else if (value === 'mixed') shown.push(`${state}=mixed`);
    else if (state === 'expanded' && (value === false || value === 'false'))
      shown.push('collapsed');
  }

  return shown;
};

const backendId = (ax: AxNode) =>
  typeof ax.backendDOMNodeId === 'number' &&
  Number.isSafeInteger(ax.backendDOMNodeId) &&
  ax.backendDOMNodeId > 0
    ? ax.backendDOMNodeId
    : undefined;

const refFor = (numbering: Numbering, backend: number) => {
  const known = numbering.byBackend.get(backend);

  if (known) return known;

  const ref = `e${numbering.counter.next++}`;

  numbering.byBackend.set(backend, ref);

  return ref;
};

type Visit = { id: string; depth: number; parentName: string };

// A link's or button's own text is already in its name.
const alreadySaid = (parentName: string, text: string) => parentName.includes(text);

type Options = { interactive?: boolean; within?: string };

const nameOf = (ax: AxNode, role: string, byId: Map<string, AxNode>, scrub: Scrub) => {
  const raw = valueOf(ax.name);

  // Layout tables and containers named after their own contents would say it all twice.
  if (typeof raw !== 'string' || role.startsWith('Layout')) return '';

  if (
    CONTAINERS.has(role) &&
    Array.isArray(ax.childIds) &&
    ax.childIds.some((child) => {
      const childRole = valueOf(byId.get(String(child))?.role);

      return typeof childRole === 'string' && !SKIPPED.has(childRole) && childRole !== 'StaticText';
    })
  )
    return '';

  // Scrubbed as the page has it, so a secret with other spacing can't slip past.
  return scrub(raw).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
};

const elementLine = (
  ax: AxNode,
  role: string,
  name: string,
  numbering: Numbering,
  interactive: boolean,
  scrub: Scrub,
) => {
  const props = properties(ax);
  const backend = backendId(ax);
  const actionable = INTERACTIVE.has(role) || (props.get('focusable') === true && name !== '');
  const shown = interactive ? actionable : actionable || name !== '' || STRUCTURE.has(role);

  if (!shown) return undefined;

  const ref =
    backend && (actionable || CLICKABLE.has(role)) ? refFor(numbering, backend) : undefined;

  const line = [
    `- ${scrub(role).slice(0, 80)}`,
    ...(name ? [JSON.stringify(name)] : []),
    ...(ref ? [`[${ref}]`] : []),
    ...flags(role, props),
  ].join(' ');

  return { line, handle: ref && backend ? ([ref, backend] as const) : undefined };
};

const startingPoints = (byId: Map<string, AxNode>, numbering: Numbering, within?: string) => {
  if (within) {
    const backend = [...numbering.byBackend].find(([, ref]) => ref === within)?.[0];
    const node = [...byId.values()].find((ax) => backend && backendId(ax) === backend);

    if (!node) throw new Error('Unknown element. Take a fresh snapshot of the whole page.');

    return [String(node.nodeId)];
  }

  const children = new Set<string>();

  for (const ax of byId.values())
    if (Array.isArray(ax.childIds)) for (const child of ax.childIds) children.add(String(child));

  return [...byId.keys()].filter((id) => !children.has(id));
};

/** The lines so far, kept within a snapshot's bounds. */
class Writer {
  readonly lines: string[] = [];
  readonly handles = new Map<string, number>();
  truncated = false;
  #size = 0;
  // The text line just written, which text split across inline elements joins up to a line's worth.
  #text: { depth: number; value: string } | undefined;

  /** Writes a line, or says the snapshot is full. */
  add(depth: number, line: string, handle?: readonly [string, number]) {
    const indented = '  '.repeat(depth) + line;

    if (this.lines.length === MAX_LINES || this.#size + indented.length > MAX_CHARS) {
      this.truncated = true;

      return false;
    }

    this.#text = undefined;

    // Only what the agent was shown can be clicked.
    if (handle) this.handles.set(handle[0], handle[1]);

    this.lines.push(indented);
    this.#size += indented.length + 1;

    return true;
  }

  text(depth: number, value: string) {
    const last = this.#text;
    const joined = last?.depth === depth && last.value.length + value.length < MAX_TEXT;
    const previous = joined ? this.lines.pop() : undefined;

    if (previous !== undefined) this.#size -= previous.length + 1;

    const merged = joined ? `${last.value} ${value}` : value;

    if (this.add(depth, `- text ${JSON.stringify(merged)}`)) {
      this.#text = { depth, value: merged };

      return true;
    }

    if (previous !== undefined) this.lines.push(previous);

    return false;
  }
}

type Walk = {
  scrub: Scrub;
  numbering: Numbering;
  interactive: boolean;
  out: Writer;
};

/** Writes one node's line, if it has one, and says whether it did. */
const writeNode = (
  { scrub, numbering, interactive, out }: Walk,
  ax: AxNode,
  role: string,
  name: string,
  { depth, parentName }: Visit,
) => {
  if (role === 'StaticText')
    return !interactive && name !== '' && !alreadySaid(parentName, name) && out.text(depth, name);

  if (ax.ignored === true || role === 'RootWebArea') return false;

  const element = elementLine(ax, role, name, numbering, interactive, scrub);

  return element !== undefined && out.add(depth, element.line, element.handle);
};

/**
 * Writes the accessibility tree as indented lines, one element each:
 * `- button "Save" [e4] disabled`. Names are JSON strings, so page text can't forge a line.
 * Unnamed wrappers are left out and their children move up a level.
 */
export const formatTree = (
  tree: AxNode[],
  hiddenNodes: Set<string>,
  scrub: Scrub,
  numbering: Numbering,
  { interactive = false, within }: Options = {},
): Snapshot => {
  const byId = new Map<string, AxNode>();

  for (const ax of tree) if (typeof ax.nodeId === 'string') byId.set(ax.nodeId, ax);

  const walk: Walk = { scrub, numbering, interactive, out: new Writer() };
  const seen = new Set<string>();

  const stack: Visit[] = startingPoints(byId, numbering, within)
    .reverse()
    .map((id) => ({ id, depth: 0, parentName: '' }));

  while (stack.length && !walk.out.truncated) {
    const visit = stack.pop() as Visit;
    const ax = byId.get(visit.id);
    const role = valueOf(ax?.role);

    if (!ax || seen.has(visit.id) || hiddenNodes.has(visit.id)) continue;

    seen.add(visit.id);

    if (typeof role !== 'string' || SKIPPED.has(role)) continue;

    const name = nameOf(ax, role, byId, scrub);
    const written = writeNode(walk, ax, role, name, visit);
    const depth = written && !interactive ? visit.depth + 1 : visit.depth;
    const parentName = written ? name : visit.parentName;

    if (Array.isArray(ax.childIds))
      for (const child of [...ax.childIds].reverse())
        if (typeof child === 'string') stack.push({ id: child, depth, parentName });
  }

  const { lines, handles, truncated } = walk.out;

  return { lines, handles, truncated };
};

/**
 * What changed between two snapshots of one document. Numbers stay with their elements, so
 * nearly every line is unique and counting lines in and out is enough; a line-ordering diff
 * library would only add the positions, which the agent doesn't act on.
 */
export const changedLines = (previous: string[], current: string[]) => {
  const counts = new Map<string, number>();

  for (const line of previous) counts.set(line, (counts.get(line) ?? 0) + 1);

  const added: string[] = [];

  for (const line of current) {
    const left = counts.get(line) ?? 0;

    if (left) counts.set(line, left - 1);
    else added.push(line);
  }

  const removed = previous.filter((line) => {
    const left = counts.get(line) ?? 0;

    if (!left) return false;

    counts.set(line, left - 1);

    return true;
  });

  return { added, removed };
};
