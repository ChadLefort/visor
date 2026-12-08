import { fileURLToPath } from 'node:url';

import * as z from 'zod/mini';

export type LucideElement = [tag: string, attributes: Record<string, string>];

const IconModuleSchema = z.object({
  __iconData: z.object({
    node: z.array(z.tuple([z.string(), z.record(z.string(), z.union([z.string(), z.number()]))])),
  }),
});

const resolved = (specifier: string) => fileURLToPath(import.meta.resolve(specifier));

// oxlint-disable-next-line visor/comments -- lucide-react re-exports renamed icons
/** Lucide keeps a renamed icon as a module that re-exports the one it names now. */
export const lucideIcon = async (name: string): Promise<LucideElement[]> => {
  const path = resolved(`lucide-react/icons/${name}`);
  const alias = /export \{ default \} from '\.\/([\w-]+)\.mjs'/.exec(await Bun.file(path).text());

  if (alias?.[1]) return lucideIcon(alias[1]);

  const { __iconData: iconData } = IconModuleSchema.parse(await import(path));

  return iconData.node.map(([tag, attributes]) => [
    tag,
    Object.fromEntries(
      Object.entries(attributes)
        .filter(([key]) => key !== 'key')
        .map(([key, value]) => [key, String(value)]),
    ),
  ]);
};

export const lucideVersion = async () =>
  z
    .object({ version: z.string() })
    .parse(await Bun.file(resolved('lucide-react/package.json')).json()).version;
