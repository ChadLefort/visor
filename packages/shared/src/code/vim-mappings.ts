import * as z from 'zod/mini';

export const VIM_MAPPING_MODES = ['normal', 'insert', 'visual'] as const;

export type VimMappingMode = (typeof VIM_MAPPING_MODES)[number];

export const VIM_MAPPING_MAX_MAPPINGS = 100;
export const VIM_MAPPING_MAX_KEYS_LENGTH = 200;

export const VimMappingSchema = z.object({
  mode: z.enum(VIM_MAPPING_MODES),
  from: z.string().check(z.maxLength(VIM_MAPPING_MAX_KEYS_LENGTH)),
  to: z.string().check(z.maxLength(VIM_MAPPING_MAX_KEYS_LENGTH)),
});

export type VimMapping = z.infer<typeof VimMappingSchema>;

export const VimMappingsSchema = z
  .array(VimMappingSchema)
  .check(z.maxLength(VIM_MAPPING_MAX_MAPPINGS));

export const parseVimMappings = (value: unknown): VimMapping[] | undefined => {
  const mappings = VimMappingsSchema.safeParse(value);

  return mappings.success ? mappings.data : undefined;
};

export const VIM_MAPPING_NAMED_KEYS = [
  'Esc',
  'CR',
  'Space',
  'Tab',
  'BS',
  'Del',
  'Ins',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'lt',
  ...Array.from({ length: 12 }, (_, index) => `F${index + 1}`),
] as const;

const NAMED_KEYS = new Map(VIM_MAPPING_NAMED_KEYS.map((name) => [name.toLowerCase(), name]));

export const VIM_MAPPING_OTHER_NAMES: Record<string, string> = {
  escape: 'Esc',
  enter: 'CR',
  return: 'CR',
  backspace: 'BS',
  delete: 'Del',
};

export const VIM_MAPPING_MODIFIERS: Record<string, string> = {
  c: 'C',
  a: 'A',
  m: 'M',
  s: 'S',
};

const MODIFIERS = new Map(Object.entries(VIM_MAPPING_MODIFIERS));

const normalizedName = (inside: string) => {
  const parts = inside.split('-');
  const name = parts.pop() ?? '';
  const prefix = parts.map((part) => MODIFIERS.get(part.toLowerCase()));

  if (prefix.some((modifier) => !modifier)) return undefined;

  const named = NAMED_KEYS.get(name.toLowerCase()) ?? VIM_MAPPING_OTHER_NAMES[name.toLowerCase()];

  if (!named && !(name.length === 1 && prefix.length)) return undefined;

  return `<${prefix.map((modifier) => `${modifier}-`).join('')}${named ?? name}>`;
};

const SPECIAL_KEY = /<[^<>\s]+>/g;

const normalizedKeys = (keys: string): { keys: string } | { unknown: string } => {
  let unknown: string | undefined;

  const normalized = keys.replace(SPECIAL_KEY, (key) => {
    const name = normalizedName(key.slice(1, -1));

    unknown ??= name ? undefined : key;

    return name ?? key;
  });

  return unknown ? { unknown } : { keys: normalized };
};

export const checkVimMapping = (
  mapping: VimMapping,
): { mapping: VimMapping } | { problem: string } => {
  const { mode } = mapping;
  const from = normalizedKeys(mapping.from.trim());
  const to = normalizedKeys(mapping.to.trim());

  if ('unknown' in from) return { problem: `${from.unknown} isn’t a key Vim knows.` };

  if ('unknown' in to) return { problem: `${to.unknown} isn’t a key Vim knows.` };

  if (!from.keys) return { problem: 'Say which keys to press.' };

  if (!to.keys) return { problem: 'Say what they should do.' };

  // Vim reads these as renaming a command rather than as keys.
  if (from.keys.startsWith(':')) return { problem: 'Mapped keys can’t start with :.' };

  return { mapping: { mode, from: from.keys, to: to.keys } };
};

const KEY = /<(?:[CSMA]-)*\w+>|./g;

export const mappingKeys = (keys: string) => keys.match(KEY) ?? [];
