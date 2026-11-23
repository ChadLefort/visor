import { type Stats } from 'node:fs';
import { lstat, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import {
  type Appearance,
  AppearanceSchema,
  DEFAULT_APPEARANCE,
  parseAppearance,
} from '@visor/shared/appearance/themes';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import { type SettingsFile, settingsFileProblem } from '@visor/shared/settings-file';
import { eq } from 'drizzle-orm';
import * as z from 'zod/mini';

import type { OwnedStore } from '@/server/database/owned-store';
import { settings } from '@/server/database/schema';
import { writeFileAtomic } from '@/server/files/write-atomic';

import {
  type ConfigContents,
  ConfigFileError,
  parseConfig,
  problemAt,
  readConfigFile,
  writeConfigFile,
} from './config-file';
import { readLocalFile, writeLocalFile } from './local-file';
import { portableSettings, splitSettings } from './scope';
import { defaultSettings, readStoredSettings, retiredProjectsFolder } from './settings';

const logger = getLogger(['visor', 'backend', 'settings']);

export const CONFIG = 'config.json';
export const LOCAL = 'local.json';

/** Where the files are and whose they must be. */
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
  /** config.json as it read; none while it has a problem, since a file that doesn't read can't be patched. */
  file?: { text: string; stats?: Stats; contents: ConfigContents };
  problem?: ConfigFileError;
  projectsFolder?: string;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// What changes when one of the files does: the link itself, the file it points at, and local.json.
const stampOf = async (root: string) => {
  const read = async (look: typeof stat, path: string) => {
    const info = await look(path).catch(() => undefined);

    return info ? `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}` : '-';
  };

  return (
    await Promise.all([
      read(lstat, join(root, CONFIG)),
      read(stat, join(root, CONFIG)),
      read(lstat, join(root, LOCAL)),
    ])
  ).join('|');
};

const issuePath = (cause: unknown): string[] => {
  const [issue] = isObject(cause) && Array.isArray(cause.issues) ? cause.issues : [];

  if (!isObject(issue)) return [];

  const path = issue.code === 'unrecognized_keys' ? issue.keys : issue.path;

  return Array.isArray(path) ? path.map(String) : [];
};

// The settings and appearance a file gives on top of this machine's own, or the problem in it.
const valuesOf = (contents: ConfigContents, text: string, local: Record<string, unknown>) => {
  const stored = (() => {
    try {
      return readStoredSettings({ ...contents.settings, ...local });
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;

      throw problemAt(text, ['settings', ...issuePath(error.cause)], error.message);
    }
  })();

  if (contents.appearance !== undefined && !isObject(contents.appearance))
    throw problemAt(text, ['appearance'], '"appearance" must be an object.');

  const appearance = z.safeParse(AppearanceSchema, {
    ...DEFAULT_APPEARANCE,
    ...contents.appearance,
  });

  if (!appearance.success)
    throw problemAt(
      text,
      ['appearance', ...issuePath(appearance.error)],
      'Pick a theme there is, and give custom themes a name and full colors.',
    );

  return { settings: stored, appearance: appearance.data };
};

const RowSchema = z.object({
  version: z.literal(2),
  settings: z.unknown(),
  appearance: z.unknown(),
});

const rowOf = (store: SettingsPlace['store']) => {
  const row = store.db.select().from(settings).where(eq(settings.singleton, 1)).get();

  if (!row) throw new Error('Application settings have not been initialized.');

  return row;
};

// The last values that read, which the row keeps so a file broken before a restart still has them.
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

// The last values that read, with this machine's own from local.json when that still reads.
const lastGood = (
  saved: { settings?: unknown; appearance?: unknown } | undefined,
  local: Record<string, unknown> | undefined,
): Values => {
  const settled = isObject(saved?.settings) ? saved.settings : {};

  return {
    settings: readStoredSettings({ ...settled, ...local }),
    appearance: parseAppearance(saved?.appearance) ?? DEFAULT_APPEARANCE,
  };
};

// A file from before local.json was split out: backed up, then its machine's own settings move.
const splitVersionOne = async (
  { root, config, uid }: SettingsPlace,
  text: string,
  raw: Record<string, unknown>,
) => {
  const stored = readStoredSettings(raw);
  const folder = retiredProjectsFolder(raw);

  await writeFileAtomic(join(root, 'config.v1.json'), text);
  await writeLocalFile(root, uid, splitSettings(stored).local);
  await writeConfigFile(
    config,
    uid,
    `${JSON.stringify(
      {
        version: 2,
        settings: { ...portableSettings(stored), ...(folder ? { projectsFolder: folder } : {}) },
      },
      null,
      2,
    )}\n`,
  );
};

const syncRow = ({ store }: SettingsPlace, values: Values) =>
  store.db.transaction((tx) => {
    const row = rowOf(store);
    const value = JSON.stringify({ version: 2, ...values });

    if (row.value === value) return row.revision;

    const saved = savedValues(row.value);

    // Only a change to the settings moves the revision; a resized sidebar isn't a conflict.
    const revision =
      saved && !Bun.deepEquals(saved.settings, values.settings) ? row.revision + 1 : row.revision;

    tx.update(settings).set({ revision, value }).where(eq(settings.singleton, 1)).run();

    return revision;
  });

// Logged once each time the problem changes, by where it is and what, never with the file's text.
const report = (
  config: string,
  previous: ConfigFileError | undefined,
  problem: ConfigFileError,
) => {
  if (
    previous?.message === problem.message &&
    previous.line === problem.line &&
    previous.column === problem.column
  )
    return;

  logger.warning('Kept the last settings that read: {problem}', {
    problem: settingsFileProblem(describe(config, problem)),
  });
};

type Read = Omit<Loaded, 'stamp' | 'revision'> | 'split';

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

    // Gone for a moment while it's moved and stowed, so the last values stay until it's back. Only
    // a new profile, with none yet, starts from an empty one.
    if (!file && saved)
      throw new ConfigFileError("It's missing. Visor keeps the last settings until it's back.");

    const text = file?.text ?? '';
    const contents = parseConfig(text);

    if (contents.version === 1) {
      await splitVersionOne(place, text, contents.settings);

      return 'split';
    }

    if (!local) {
      local = splitSettings(defaultSettings()).local;
      await writeLocalFile(root, uid, local);
    }

    return {
      ...valuesOf(contents, text, local),
      file: { text, stats: file?.file, contents },
      projectsFolder: retiredProjectsFolder(contents.settings),
    };
  } catch (error) {
    const problem = asProblem(error);

    report(config, previous?.problem, problem);

    return { ...lastGood(saved, local), problem };
  }
};

/**
 * Reads the settings files when they've changed since the last read, keeping the last values that
 * read while config.json doesn't, and the revision that moves when the settings do.
 */
export const createSettingsReader = (place: SettingsPlace) => {
  let loaded: Loaded | undefined;

  const load = async (): Promise<Loaded> => {
    const stamp = await stampOf(place.root);

    if (loaded?.stamp === stamp) return loaded;

    const read = await readFiles(place, loaded);

    if (read === 'split') return load();

    loaded = { ...read, stamp, revision: syncRow(place, read) };

    return loaded;
  };

  return load;
};
