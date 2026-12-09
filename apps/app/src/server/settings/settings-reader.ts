import type { Stats } from 'node:fs';
import { lstat, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import {
  AppearanceSchema,
  DEFAULT_APPEARANCE,
  parseAppearance,
} from '@visor/shared/appearance/themes';
import type { Appearance } from '@visor/shared/appearance/themes';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { settingsFileProblem } from '@visor/shared/settings/settings-file';
import type { SettingsFile } from '@visor/shared/settings/settings-file';
import { JsonObjectSchema } from '@visor/shared/wire';
import { eq } from 'drizzle-orm';
import * as z from 'zod/mini';

import type { OwnedStore } from '~/server/database/owned-store';
import { settings } from '~/server/database/schema';

import {
  CONFIG_VERSION,
  ConfigFileError,
  parseConfig,
  problemAt,
  readConfigFile,
} from './config-file';
import type { ConfigContents } from './config-file';
import { readLocalFile, writeLocalFile } from './local-file';
import { CONFIG_FILE, LOCAL_FILE } from './machine-settings';
import { splitSettings } from './scope';
import { defaultSettings, readStoredSettings } from './settings';

const logger = getLogger(['visor', 'backend', 'settings']);

export type SettingsPlace = {
  store: Pick<OwnedStore, 'db'>;
  root: string;
  config: string;
  uid: number;
};

type Values = { settings: SettingsValues; appearance: Appearance };

export type Loaded = Values & {
  stamp: string;
  revision: number;
  file?: { text: string; stats?: Stats; contents: ConfigContents };
  problem?: ConfigFileError;
};

const stampOf = async (root: string) => {
  const read = async (look: typeof stat, path: string) => {
    const info = await look(path).catch(() => undefined);

    return info ? `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}` : '-';
  };

  return (
    await Promise.all([
      read(lstat, join(root, CONFIG_FILE)),
      read(stat, join(root, CONFIG_FILE)),
      read(lstat, join(root, LOCAL_FILE)),
    ])
  ).join('|');
};

const KeysSchema = z.catch(z.array(z.unknown()), []);

const CauseSchema = z.object({
  issues: z.tuple(
    [z.object({ code: z.optional(z.unknown()), keys: KeysSchema, path: KeysSchema })],
    z.unknown(),
  ),
});

const issuePath = (cause: unknown): string[] => {
  const parsed = z.safeParse(CauseSchema, cause);

  if (!parsed.success) return [];

  const [issue] = parsed.data.issues;

  return (issue.code === 'unrecognized_keys' ? issue.keys : issue.path).map(String);
};

const AppearanceFieldsSchema = z.optional(JsonObjectSchema);

const valuesOf = (contents: ConfigContents, text: string, local: Record<string, unknown>) => {
  const stored = (() => {
    try {
      return readStoredSettings({ ...contents.settings, ...local });
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;

      throw problemAt(text, ['settings', ...issuePath(error.cause)], error.message);
    }
  })();

  const written = z.safeParse(AppearanceFieldsSchema, contents.appearance);

  if (!written.success) throw problemAt(text, ['appearance'], '"appearance" must be an object.');

  const appearance = z.safeParse(AppearanceSchema, { ...DEFAULT_APPEARANCE, ...written.data });

  if (!appearance.success) {
    throw problemAt(
      text,
      ['appearance', ...issuePath(appearance.error)],
      'Pick a theme there is, and give custom themes a name and full colors.',
    );
  }

  return { settings: stored, appearance: appearance.data };
};

const RowSchema = z.object({
  version: z.literal(CONFIG_VERSION),
  settings: z.unknown(),
  appearance: z.unknown(),
});

const rowOf = (store: SettingsPlace['store']) => {
  const row = store.db.select().from(settings).where(eq(settings.singleton, 1)).get();

  if (!row) throw new Error('Application settings have not been initialized.');

  return row;
};

const savedValues = (value: string) => {
  try {
    const saved = z.safeParse(RowSchema, JSON.parse(value));

    return saved.success ? saved.data : undefined;
  } catch {
    return undefined;
  }
};

export const describe = (config: string, problem: ConfigFileError): SettingsFile => ({
  path: problem.file ?? config,
  problem: {
    message: problem.message,
    ...(problem.line ? { line: problem.line, column: problem.column ?? 1 } : {}),
  },
});

const SettledSchema = z.catch(JsonObjectSchema, () => ({}));

const lastGood = (
  saved: { settings?: unknown; appearance?: unknown } | undefined,
  local: Record<string, unknown> | undefined,
): Values => {
  const settled = z.parse(SettledSchema, saved?.settings);

  const resolvedSettings = (() => {
    if (!local) return readStoredSettings(settled);

    try {
      return readStoredSettings({ ...settled, ...local });
    } catch {
      return readStoredSettings(settled);
    }
  })();

  return {
    settings: resolvedSettings,
    appearance: parseAppearance(saved?.appearance) ?? DEFAULT_APPEARANCE,
  };
};

const syncRow = ({ store }: SettingsPlace, values: Values) =>
  store.db.transaction((tx) => {
    const row = rowOf(store);
    const value = JSON.stringify({ version: CONFIG_VERSION, ...values });

    if (row.value === value) return row.revision;

    const saved = savedValues(row.value);

    // Only a settings change bumps revision; appearance edits shouldn't cause save conflicts.
    const revision =
      saved && !Bun.deepEquals(saved.settings, values.settings) ? row.revision + 1 : row.revision;

    tx.update(settings).set({ revision, value }).where(eq(settings.singleton, 1)).run();

    return revision;
  });

const report = (
  config: string,
  previous: ConfigFileError | undefined,
  problem: ConfigFileError,
) => {
  if (
    previous?.file === problem.file &&
    previous?.message === problem.message &&
    previous.line === problem.line &&
    previous.column === problem.column
  ) {
    return;
  }

  logger.warning('Kept the last settings that read: {problem}', {
    problem: settingsFileProblem(describe(config, problem)),
  });
};

type Read = Omit<Loaded, 'stamp' | 'revision'>;

const asProblem = (error: unknown) =>
  error instanceof ConfigFileError
    ? error
    : new ConfigFileError(error instanceof Error ? error.message : String(error));

const readFiles = async (place: SettingsPlace, previous: Loaded | undefined): Promise<Read> => {
  const { root, config, uid } = place;
  const saved = previous ?? savedValues(rowOf(place.store).value);
  let local: Record<string, unknown> | undefined;

  try {
    local = await readLocalFile(root, uid);

    const file = await readConfigFile(config, uid);

    // A missing file on an existing profile may be mid-stow; keep last good values instead of resetting.
    if (!file && saved) {
      throw new ConfigFileError("It's missing. Visor keeps the last settings until it's back.");
    }

    const text = file?.text ?? '';
    const contents = parseConfig(text);

    if (!local) {
      local = splitSettings(saved ? lastGood(saved, undefined).settings : defaultSettings()).local;
      await writeLocalFile(root, uid, local);
    }

    return {
      ...valuesOf(contents, text, local),
      file: { text, stats: file?.file, contents },
    };
  } catch (error) {
    const problem = asProblem(error);

    report(config, previous?.problem, problem);

    return { ...lastGood(saved, local), problem };
  }
};

export const createSettingsReader = (place: SettingsPlace) => {
  let loaded: Loaded | undefined;

  const load = async (): Promise<Loaded> => {
    const stamp = await stampOf(place.root);

    if (loaded?.stamp === stamp) return loaded;

    const read = await readFiles(place, loaded);

    loaded = { ...read, stamp, revision: syncRow(place, read) };

    return loaded;
  };

  return load;
};
