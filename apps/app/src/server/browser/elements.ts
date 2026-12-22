import type { Snapshot, SnapshotElement } from './snapshot';

type Named = { role?: string; name: string };

export type Wanted = { ref: string } | (Named & { inside?: Named });

type Tree = Pick<Snapshot, 'lines' | 'elements'>;

const NUMBER = /^e\d+$/;
const QUOTED = /"(?:[^"\\]|\\.)*"/;

const NAMED = new RegExp(
  `^(?:- )?([a-z]+)\\s+(${QUOTED.source})(?:\\s+\\[(e\\d+)\\])?(?:.*?\\sin\\s+(?:the\\s+)?([a-z]+)\\s+(${QUOTED.source}))?`,
  'i',
);

const UNNAMED = /^(?:- )?[a-z]+ \[(e\d+)\]/i;

const unquoted = (value: string) => {
  try {
    return String(JSON.parse(value));
  } catch {
    return value.slice(1, -1);
  }
};

export const readWanted = (node: string): Wanted => {
  const value = node.trim();

  if (NUMBER.test(value)) return { ref: value };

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

  const numbered = UNNAMED.exec(value)?.[1];

  return numbered ? { ref: numbered } : { name: value.replace(/^(["'])(.*)\1$/s, '$2') };
};

const plain = (value: string) => value.replaceAll(/\s+/g, ' ').trim().toLowerCase();

const indentOf = (line = '') => line.length - line.trimStart().length;

const roleOf = (line: string) => /^\s*- ([a-z]+)/i.exec(line)?.[1]?.toLowerCase();

const nameIn = (line: string) => {
  const quoted = QUOTED.exec(line)?.[0];

  return quoted === undefined ? undefined : unquoted(quoted);
};

const heldBy = (lines: readonly string[], at: number) => {
  const indent = indentOf(lines[at]);
  const end = lines.findIndex((line, below) => below > at && indentOf(line) <= indent);

  return lines.slice(at, end === -1 ? undefined : end);
};

const holds = (held: readonly string[], name: string) =>
  held.some((line) => plain(nameIn(line) ?? '').includes(plain(name)));

const surroundings = (lines: readonly string[], at: number) => {
  const found: { role: string | undefined; lines: readonly string[] }[] = [];
  let indent = indentOf(lines[at]);

  for (let above = at - 1; above >= 0 && indent > 0; above--) {
    if (indentOf(lines[above]) >= indent) continue;

    indent = indentOf(lines[above]);

    found.push({ role: roleOf(lines[above] ?? ''), lines: heldBy(lines, above) });
  }

  return found;
};

const isInside = (lines: readonly string[], at: number, { role, name }: Named) =>
  surroundings(lines, at).some((outer) => outer.role === role && holds(outer.lines, name));

export const matching = (
  { lines, elements }: Tree,
  { role, name, inside }: Named & { inside?: Named },
  { wholeName = false } = {},
) => {
  const wanted = plain(name);

  const fits = elements.filter(
    (element) =>
      (!role || element.role.toLowerCase() === role) &&
      (!inside || isInside(lines, element.at, inside)),
  );

  const best = [
    fits.filter((element) => element.name === name),
    fits.filter((element) => !role && element.role === name),
    fits.filter((element) => plain(element.name) === wanted),
    fits.filter((element) => !wholeName && wanted !== '' && plain(element.name).includes(wanted)),
    fits.filter(
      (element) => role && wanted && !element.name && holds(heldBy(lines, element.at), name),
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

const placeOf = (lines: readonly string[], { at, name }: SnapshotElement) => {
  const inIt = name ? undefined : heldBy(lines, at).map(nameIn).find(Boolean);

  if (inIt) return ` with ${JSON.stringify(inIt)}`;

  for (const outer of surroundings(lines, at)) {
    if (!outer.role || !TELLING.has(outer.role)) continue;

    const said = outer.lines.map(nameIn).find((each) => each && each !== name);

    if (said) return ` in ${outer.role} ${JSON.stringify(said)}`;
  }

  return '';
};

const SHOWN = 12;

const listed = (lines: readonly string[], elements: readonly SnapshotElement[]) =>
  [
    ...elements
      .slice(0, SHOWN)
      .map((element) => `${(lines[element.at] ?? '').trim()}${placeOf(lines, element)}`),
    ...(elements.length > SHOWN ? [`and ${elements.length - SHOWN} more`] : []),
  ].join('\n');

export const severalMatch = (node: string, { lines }: Tree, found: readonly SnapshotElement[]) =>
  `${found.length} elements match ${node}, so nothing happened. Pass one of these, by its number or with what it's in:\n${listed(lines, found)}`;

export const noneMatch = (
  node: string,
  { lines, elements }: Tree,
  wanted: Named & { inside?: Named },
  seconds: number,
) => {
  const close = matching({ lines, elements }, wanted);
  const alike = elements.filter((element) => element.role.toLowerCase() === wanted.role);

  const shown =
    [close, alike].find((found) => found.length) ?? elements.filter((element) => element.control);

  return `Nothing on the page matched ${node} within ${seconds} seconds, so nothing happened. ${shown.length ? `The page has:\n${listed(lines, shown)}` : 'The page has nothing to click or type into yet.'}`;
};
