import type { Snapshot, SnapshotElement, SnapshotItem } from './snapshot';

type Named = { role?: string; name: string };

type Sought = Named & { inside?: Named };

export type Wanted = { ref: string } | (Sought & { or?: Named; selector?: true });

type Tree = Pick<Snapshot, 'items' | 'lines' | 'elements'>;

const NUMBER = /^[@[]?(?:ref=)?(e\d+)\]?$/;
const UNNAMED = /^(?:- )?[a-z]+\s+\[(?:ref=)?(e\d+)\]/i;
const NUMBER_LAST = /[([](?:ref=)?(e\d+)[)\]]$/;
const ASKED = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/;

const NAMED = new RegExp(
  `^(?:- )?([a-z]+)\\s+(${ASKED.source})(?:\\s+\\[(e\\d+)\\])?(?:.*?\\sin\\s+(?:the\\s+)?([a-z]+)\\s+(${ASKED.source}))?`,
  'i',
);

// oxlint-disable-next-line visor/comments -- models write these out of habit
// The ways Playwright's own languages name an element, which models know by heart.
const BORROWED = [
  new RegExp(`^(?<role>[a-z]+):(?:has-text|text)\\((?<name>${ASKED.source})\\)$`, 'i'),
  new RegExp(`^role=(?<role>[a-z]+)\\[name=(?<name>${ASKED.source})i?\\]$`, 'i'),
  new RegExp(
    `^(?:page\\.)?getByRole\\(['"](?<role>[a-z]+)['"],\\s*\\{\\s*name:\\s*(?<name>${ASKED.source}).*\\)$`,
    'i',
  ),
  new RegExp(`^(?:page\\.)?getBy(?:Text|Label)\\((?<name>${ASKED.source}).*\\)$`, 'i'),
  /^text=(?<name>.+)$/i,
];

const SELECTOR =
  /^(?:[#.][\w-]+|css=.+|xpath=.+|\/\/.+|(?:[a-z]+\d?)?\[[\w-]+[\^$*~|]?=.+\]|[a-z]+\d?[#.][\w-]+)(?:$|[\s>:.#[])/i;

const ROLE_LAST =
  /^(.+?)\s+(button|link|textbox|searchbox|combobox|checkbox|radio|switch|tab|menuitem|option|heading|row|dialog)$/i;

const unquoted = (value: string) => {
  try {
    return String(JSON.parse(value));
  } catch {
    return /^(["']).*\1$/s.test(value) ? value.slice(1, -1) : value;
  }
};

const borrowed = (value: string): Named | undefined => {
  const groups = BORROWED.map((pattern) => pattern.exec(value)?.groups).find(Boolean);

  return groups?.name === undefined
    ? undefined
    : { role: groups.role?.toLowerCase(), name: unquoted(groups.name) };
};

const roleLast = (value: string): Named | undefined => {
  const [, name, role] = ROLE_LAST.exec(value) ?? [];

  return name && role ? { role: role.toLowerCase(), name: unquoted(name) } : undefined;
};

export const readWanted = (node: string): Wanted => {
  const value = node.trim();
  const number = NUMBER.exec(value)?.[1];

  if (number) return { ref: number };

  const [, role, name, ref, insideRole, insideName] = NAMED.exec(value) ?? [];

  if (ref) return { ref };

  if (role && name) {
    return {
      role: role.toLowerCase(),
      name: unquoted(name),
      ...(insideRole && insideName
        ? { inside: { role: insideRole.toLowerCase(), name: unquoted(insideName) } }
        : {}),
    };
  }

  const last = (UNNAMED.exec(value) ?? NUMBER_LAST.exec(value))?.[1];

  if (last) return { ref: last };

  const known = borrowed(value);

  if (known) return known;

  const or = roleLast(value);

  return {
    name: unquoted(value),
    ...(or ? { or } : {}),
    ...(SELECTOR.test(value) ? { selector: true as const } : {}),
  };
};

const plain = (value: string) => value.replaceAll(/\s+/g, ' ').trim().toLowerCase();

const heldBy = (items: readonly SnapshotItem[], at: number) => {
  const depth = items[at]?.depth ?? 0;
  const end = items.findIndex((item, below) => below > at && item.depth <= depth);

  return items.slice(at, end === -1 ? undefined : end);
};

const holds = (held: readonly SnapshotItem[], name: string) =>
  held.some((item) => plain(item.name).includes(plain(name)));

const surroundings = (items: readonly SnapshotItem[], at: number) => {
  const found: { role: string; items: readonly SnapshotItem[] }[] = [];
  let depth = items[at]?.depth ?? 0;

  for (let above = at - 1; above >= 0 && depth > 0; above--) {
    const outer = items[above];

    if (!outer || outer.depth >= depth) continue;

    depth = outer.depth;

    found.push({ role: outer.role.toLowerCase(), items: heldBy(items, above) });
  }

  return found;
};

const says = (held: readonly SnapshotItem[], name: string) =>
  held.some((item) => plain(item.name) === plain(name));

type Holds = (held: readonly SnapshotItem[], name: string) => boolean;

const isInside = (
  items: readonly SnapshotItem[],
  at: number,
  { role, name }: Named,
  holding: Holds,
) => surroundings(items, at).some((outer) => outer.role === role && holding(outer.items, name));

// oxlint-disable-next-line visor/comments -- why a looser match can't stand in once one row says exactly this
/** A row that says exactly "Customer 1" is the one meant, so "Customer 10" never gets its click. */
const heldInside = (
  { items, elements }: Tree,
  inside: Named | undefined,
): readonly SnapshotElement[] => {
  if (!inside) return elements;

  const within = (holding: Holds) =>
    elements.filter((element) => isInside(items, element.at, inside, holding));

  const exact = within(says);

  return exact.length ? exact : within(holds);
};

export const matching = (
  tree: Tree,
  { role, name, inside }: Sought,
  { wholeName = false } = {},
) => {
  const wanted = plain(name);

  const fits = heldInside(tree, inside).filter(
    (element) => !role || element.role.toLowerCase() === role,
  );

  const best = [
    fits.filter((element) => element.name === name),
    fits.filter((element) => !role && element.role === name),
    fits.filter((element) => plain(element.name) === wanted),
    fits.filter((element) => !wholeName && wanted !== '' && plain(element.name).includes(wanted)),
    fits.filter(
      (element) => role && wanted && !element.name && holds(heldBy(tree.items, element.at), name),
    ),
  ].find((found) => found.length);

  const controls = best?.filter((element) => element.control);

  return (controls?.length ? controls : best) ?? [];
};

const TELLING = new Set([
  'row',
  'listitem',
  'treeitem',
  'article',
  'dialog',
  'alertdialog',
  'group',
  'region',
  'form',
]);

const placeOf = (items: readonly SnapshotItem[], { at, name }: SnapshotElement) => {
  const inIt = name ? undefined : heldBy(items, at).find((item) => item.name)?.name;

  if (inIt) return ` with ${JSON.stringify(inIt)}`;

  for (const outer of surroundings(items, at)) {
    if (!TELLING.has(outer.role)) continue;

    const said = outer.items.find((item) => item.name && item.name !== name)?.name;

    if (said) return ` in ${outer.role} ${JSON.stringify(said)}`;
  }

  return '';
};

const SHOWN = 12;

const listed = ({ items, lines }: Tree, elements: readonly SnapshotElement[]) =>
  [
    ...elements
      .slice(0, SHOWN)
      .map((element) => `${(lines[element.at] ?? '').trim()}${placeOf(items, element)}`),
    ...(elements.length > SHOWN ? [`and ${elements.length - SHOWN} more`] : []),
  ].join('\n');

export const severalMatch = (node: string, tree: Tree, found: readonly SnapshotElement[]) =>
  `${found.length} elements match ${node}, so nothing happened. Pass one of these, by its number or with what it's in:\n${listed(tree, found)}`;

export const noneMatch = (node: string, tree: Tree, wanted: Sought, seconds: number) => {
  const close = matching(tree, wanted);
  const alike = tree.elements.filter((element) => element.role.toLowerCase() === wanted.role);

  const shown =
    [close, alike].find((found) => found.length) ??
    tree.elements.filter((element) => element.control);

  return `Nothing on the page matched ${node} within ${seconds} seconds, so nothing happened. ${shown.length ? `The page has:\n${listed(tree, shown)}` : 'The page has nothing to click or type into yet.'}`;
};

export const notASelector = (node: string) =>
  `${node} is a CSS or XPath selector, which the screen tool doesn't take, so nothing happened. Name the element as a snapshot does, like button "Save" or button "Edit" in row "Ada", or pass its number, like e4.`;
