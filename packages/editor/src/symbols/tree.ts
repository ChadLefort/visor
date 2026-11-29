export type SymbolNode = {
  id: string;
  name: string;
  kind: number;
  line: number;
  column: number;
  from: number;
  to: number;
  children: SymbolNode[];
};

export const symbolTrail = (symbols: readonly SymbolNode[], at: number): SymbolNode[] => {
  const inside = symbols.find(({ from, to }) => from <= at && at <= to);

  return inside ? [inside, ...symbolTrail(inside.children, at)] : [];
};

export const sameTrail = (a: readonly SymbolNode[], b: readonly SymbolNode[]) =>
  a.length === b.length && a.every((symbol, index) => symbol === b[index]);

const named = ({ name }: SymbolNode, query: string) => name.toLowerCase().includes(query);

const normal = (query: string) => query.trim().toLowerCase();

export const filterSymbols = (symbols: readonly SymbolNode[], query: string): SymbolNode[] => {
  const wanted = normal(query);

  if (!wanted) return [...symbols];

  return symbols.flatMap((symbol) => {
    const children = filterSymbols(symbol.children, wanted);

    return children.length || named(symbol, wanted) ? [{ ...symbol, children }] : [];
  });
};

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

export const parentIds = (symbols: readonly SymbolNode[]): string[] =>
  symbols.flatMap(({ id, children }) => (children.length ? [id, ...parentIds(children)] : []));

export const matchIn = (name: string, query: string) => {
  const wanted = normal(query);
  const start = wanted ? name.toLowerCase().indexOf(wanted) : -1;

  return start < 0 ? undefined : { start, end: start + wanted.length };
};
