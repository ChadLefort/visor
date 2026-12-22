export type RouteParts<Path extends string> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | RouteParts<Rest>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;

export const filledRoute = (route: string, parts: Readonly<Record<string, string>> = {}) =>
  route.replaceAll(/:(\w+)/g, (_, name: string) => encodeURIComponent(parts[name] ?? ''));

type Query = Readonly<Record<string, string | undefined>>;

export const withQuery = (path: string, query: Query) => {
  const search = new URLSearchParams();

  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) search.set(name, value);
  }

  return search.size ? `${path}?${search}` : path;
};
