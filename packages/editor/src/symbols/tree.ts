/** A symbol in the file showing, with where it is in the document that was asked about. */
export type SymbolNode = {
  /** The same from one answer to the next while its place among its siblings doesn't change. */
  id: string;
  name: string;
  kind: number;
  /** Where its name is, counting lines and columns from one. */
  line: number;
  column: number;
  from: number;
  to: number;
  children: SymbolNode[];
};

/** The symbols a position is inside, outermost first. */
export const symbolTrail = (symbols: readonly SymbolNode[], at: number): SymbolNode[] => {
  const inside = symbols.find(({ from, to }) => from <= at && at <= to);

  return inside ? [inside, ...symbolTrail(inside.children, at)] : [];
};

export const sameTrail = (a: readonly SymbolNode[], b: readonly SymbolNode[]) =>
  a.length === b.length && a.every((symbol, index) => symbol === b[index]);

const named = ({ name }: SymbolNode, query: string) => name.toLowerCase().includes(query);

const normal = (query: string) => query.trim().toLowerCase();

/** What matches, along with whatever it's inside, so it keeps its place. */
export const filterSymbols = (symbols: readonly SymbolNode[], query: string): SymbolNode[] => {
  const wanted = normal(query);

  if (!wanted) return [...symbols];

  return symbols.flatMap((symbol) => {
    const children = filterSymbols(symbol.children, wanted);

    return children.length || named(symbol, wanted) ? [{ ...symbol, children }] : [];
  });
};

/** The first symbol whose own name matches, in the order they're listed. */
export const firstMatch = (
  symbols: readonly SymbolNode[],
  query: string,
): SymbolNode | undefined => {
  const wanted = normal(query);

  for (const symbol of symbols) {
    if (named(symbol, wanted)) return symbol;

    const inside = firstMatch(symbol.children, wanted);

    if (inside) return inside;
  }

  return undefined;
};

/** Every symbol with others inside it, which are what can open and close. */
export const parentIds = (symbols: readonly SymbolNode[]): string[] =>
  symbols.flatMap(({ id, children }) => (children.length ? [id, ...parentIds(children)] : []));

/** Where a query shows in a name, to mark it. */
export const matchIn = (name: string, query: string) => {
  const wanted = normal(query);
  const start = wanted ? name.toLowerCase().indexOf(wanted) : -1;

  return start < 0 ? undefined : { start, end: start + wanted.length };
};
