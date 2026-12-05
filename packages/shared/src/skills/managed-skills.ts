import * as z from 'zod/mini';

export const SKILL_MANIFEST_FILE = '.visor-skill.json';
export const SKILL_MANIFEST_VERSION = 1;
export const SKILL_NAME_PATTERN = /^[A-Za-z0-9][\w-]{0,63}$/;

export const MANAGED_SKILL_STATUSES = [
  'current',
  'outdated',
  'modified',
  'missing',
  'linked',
  'foreign',
  'unreadable',
] as const;

export const ManagedSkillStatusSchema = z.enum(MANAGED_SKILL_STATUSES);

export type ManagedSkillStatus = z.infer<typeof ManagedSkillStatusSchema>;

export const SKILL_ORIGINS = ['visor', 'cli'] as const;

export const SkillOriginSchema = z.enum(SKILL_ORIGINS);

export type SkillOrigin = z.infer<typeof SkillOriginSchema>;

export const SKILL_ACTIONS = [
  'installed',
  'updated',
  'replaced',
  'removed',
  'unchanged',
  'skipped',
  'conflict',
  'error',
] as const;

export const SkillActionSchema = z.enum(SKILL_ACTIONS);

export type SkillAction = z.infer<typeof SkillActionSchema>;

export type SkillBundle = {
  name: string;
  files: Readonly<Record<string, string>>;
  origin?: SkillOrigin;
  version?: number;
};

export const SkillCliIdentitySchema = z.object({
  id: z.string(),
  name: z.optional(z.string()),
});

export type SkillCliIdentity = z.infer<typeof SkillCliIdentitySchema>;

export const SkillManifestSchema = z.object({
  version: z.literal(SKILL_MANIFEST_VERSION),
  name: z.string().check(z.regex(SKILL_NAME_PATTERN)),
  cli: z.string().check(z.minLength(1)),
  bundleVersion: z.optional(z.number()),
  files: z.record(z.string(), z.string()),
});

export type SkillManifest = z.infer<typeof SkillManifestSchema>;

export const SkillStatusItemSchema = z.object({
  name: z.string(),
  description: z.string(),
  origin: SkillOriginSchema,
  status: ManagedSkillStatusSchema,
  installed: z.boolean(),
  files: z.array(z.string()),
  path: z.string(),
  linkTarget: z.optional(z.string()),
  error: z.optional(z.string()),
  installedNewer: z.optional(z.boolean()),
});

export type SkillStatusItem = z.infer<typeof SkillStatusItemSchema>;

export const SkillStatusReportSchema = z.object({
  directory: z.string(),
  folder: z.string(),
  cli: SkillCliIdentitySchema,
  skills: z.array(SkillStatusItemSchema),
});

export type SkillStatusReport = z.infer<typeof SkillStatusReportSchema>;

export const SkillActionItemSchema = z.object({
  name: z.string(),
  origin: SkillOriginSchema,
  before: ManagedSkillStatusSchema,
  action: SkillActionSchema,
  path: z.string(),
  linkTarget: z.optional(z.string()),
  reason: z.optional(z.string()),
});

export type SkillActionItem = z.infer<typeof SkillActionItemSchema>;

export const SkillActionReportSchema = z.object({
  directory: z.string(),
  folder: z.string(),
  cli: SkillCliIdentitySchema,
  dryRun: z.boolean(),
  results: z.array(SkillActionItemSchema),
  skills: z.array(SkillStatusItemSchema),
});

export type SkillActionReport = z.infer<typeof SkillActionReportSchema>;

const FRONTMATTER = /^---(\r?\n)([\s\S]*?)\r?\n---/u;
const SLASH_ONLY = 'disable-model-invocation';
const SLASH_ONLY_LINE = /^disable-model-invocation\s*:/u;
const SLASH_ONLY_TRUE = /^disable-model-invocation\s*:\s*true\s*(?:#.*)?$/u;
const DESCRIPTION_LINE = /^description\s*:\s*(.*)$/u;

export const withSlashOnly = (text: string, slashOnly: boolean) => {
  const header = FRONTMATTER.exec(text);

  if (!header) return undefined;

  const [whole, newline = '\n', fields = ''] = header;
  const kept = fields.split(/\r?\n/u).filter((line) => !SLASH_ONLY_LINE.test(line));
  const lines = slashOnly ? [...kept, `${SLASH_ONLY}: true`] : kept;

  return `---${newline}${lines.join(newline)}${newline}---${text.slice(whole.length)}`;
};

export const stripSlashOnly = (text: string) => withSlashOnly(text, false) ?? text;

export const hasSlashOnly = (text: string) => {
  const fields = FRONTMATTER.exec(text)?.[2];

  if (!fields) return false;

  return fields.split(/\r?\n/u).some((line) => SLASH_ONLY_TRUE.test(line));
};

const unquoteYamlScalar = (raw: string) => {
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    try {
      const parsed: unknown = JSON.parse(raw);

      if (typeof parsed === 'string') return parsed;
    } catch {
      return raw.slice(1, -1);
    }
  }

  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    return raw.slice(1, -1).replaceAll("''", "'");
  }

  return raw;
};

const readBlockScalar = (lines: readonly string[], startIndex: number, folded: boolean) => {
  const collected: string[] = [];

  for (let index = startIndex; index < lines.length; index++) {
    const line = lines[index] ?? '';

    if (line.trim() === '') {
      collected.push('');
      continue;
    }

    if (!/^[ \t]/u.test(line)) break;

    collected.push(line.trim());
  }

  return (folded ? collected.join(' ') : collected.join('\n')).trim();
};

export const parseSkillDescription = (markdown: string) => {
  const fields = FRONTMATTER.exec(markdown)?.[2];

  if (!fields) return '';

  const lines = fields.split(/\r?\n/u);

  for (let index = 0; index < lines.length; index++) {
    const match = DESCRIPTION_LINE.exec(lines[index] ?? '');

    if (!match) continue;

    const value = (match[1] ?? '').trim();

    if (/^[>|][+-]?$/u.test(value)) {
      return readBlockScalar(lines, index + 1, value.startsWith('>'));
    }

    return unquoteYamlScalar(value);
  }

  return '';
};

export const isSafeSkillFilePath = (file: string) => {
  if (!file || file.startsWith('/') || file.includes('\\') || file.includes('\0')) return false;

  const segments = file.split('/');

  return segments.every(
    (segment) =>
      segment.length > 0 &&
      segment !== '.' &&
      segment !== '..' &&
      segment !== SKILL_MANIFEST_FILE &&
      segment !== '.DS_Store',
  );
};

export const mergeSkillBundles = (
  base: readonly SkillBundle[],
  extra: readonly SkillBundle[] = [],
): SkillBundle[] => {
  const byName = new Map<string, SkillBundle>();

  for (const skill of base) {
    byName.set(skill.name, { ...skill, origin: skill.origin ?? 'visor' });
  }

  for (const skill of extra) {
    byName.set(skill.name, { ...skill, origin: skill.origin ?? 'cli' });
  }

  return [...byName.values()].sort((first, second) => first.name.localeCompare(second.name));
};
