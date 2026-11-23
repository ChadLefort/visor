import { dirname, join } from 'node:path';

import type { Appearance } from '@visor/shared/appearance/themes';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import { type SettingsFile, settingsFileProblem } from '@visor/shared/settings-file';

import type { OwnedStore } from '@/server/database/owned-store';

import { ConfigFileError, patchConfig, readConfigFile, writeConfigFile } from './config-file';
import { readLocalFile, writeLocalFile } from './local-file';
import { portableSettings, splitSettings } from './scope';
import {
  CONFIG,
  createSettingsReader,
  describe,
  type Loaded,
  LOCAL,
  type SettingsPlace,
} from './settings-reader';
import { watchSettingsFiles } from './settings-watch';

type Load = () => Promise<Loaded>;

const ownerUid = () => {
  const uid = process.getuid?.();

  if (uid === undefined) throw new Error('File settings require an OS filesystem owner.');

  return uid;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Writes a new profile's settings files. Files already there, like a stowed config.json, win. */
export const createSettingsFiles = async (database: string, values: SettingsValues) => {
  const uid = ownerUid();
  const root = dirname(database);

  if ((await readLocalFile(root, uid)) === undefined)
    await writeLocalFile(root, uid, splitSettings(values).local);

  const existing = await readConfigFile(join(root, CONFIG), uid).catch(() => true);

  if (!existing)
    await writeConfigFile(
      join(root, CONFIG),
      uid,
      patchConfig('', 'settings', {}, portableSettings(values)),
    );
};

// Nothing is saved over a config.json that doesn't read, so the owner's edit isn't lost.
const readable = ({ config }: SettingsPlace, current: Loaded) => {
  if (current.problem || !current.file)
    throw new RequestError(
      'settings-file-invalid',
      `Settings can't be saved until config.json reads. ${settingsFileProblem(
        describe(config, current.problem ?? new ConfigFileError("It doesn't read.")),
      )}`,
    );

  return current.file;
};

const saveSettings = async (
  place: SettingsPlace,
  load: Load,
  revision: number,
  values: SettingsValues,
) => {
  const current = await load();
  const file = readable(place, current);

  if (current.revision !== revision)
    throw new RequestError('settings-conflict', 'Settings changed. Reload before saving.');

  const before = splitSettings(current.settings);
  const after = splitSettings(values);

  if (!Bun.deepEquals(before.local, after.local))
    await writeLocalFile(place.root, place.uid, after.local);

  const text = patchConfig(
    file.text,
    'settings',
    { ...file.contents.settings, ...before.portable },
    after.portable,
  );

  if (text !== file.text) await writeConfigFile(place.config, place.uid, text, file.stats);

  return load();
};

const saveAppearance = async (
  place: SettingsPlace,
  load: Load,
  change: (current: Appearance) => Appearance,
) => {
  const current = await load();
  const file = readable(place, current);
  const written = isObject(file.contents.appearance) ? file.contents.appearance : {};

  const text = patchConfig(
    file.text,
    'appearance',
    { ...written, ...current.appearance },
    change(current.appearance),
  );

  if (text !== file.text) await writeConfigFile(place.config, place.uid, text, file.stats);

  return load();
};

// Who hears changes, told once per change wherever it came from: a save here or an edit of the files.
const createListeners = (place: SettingsPlace, settle: () => Promise<void>) => {
  const settingsListeners = new Set<(values: SettingsValues) => void>();
  const appearanceListeners = new Set<() => void>();
  let heard: { revision: number; appearance: Appearance } | undefined;
  let stop: (() => void) | undefined;

  const listen = <T>(listeners: Set<T>, listener: T) => {
    listeners.add(listener);
    stop ??= watchSettingsFiles(place.root, { config: CONFIG, local: LOCAL }, settle);

    return () => {
      listeners.delete(listener);

      if (settingsListeners.size || appearanceListeners.size) return;

      stop?.();
      stop = undefined;
    };
  };

  return {
    notify: (current: Loaded) => {
      const before = heard;

      heard = { revision: current.revision, appearance: current.appearance };

      if (before && before.revision !== current.revision)
        for (const listener of settingsListeners) listener(current.settings);

      if (before && !Bun.deepEquals(before.appearance, current.appearance))
        for (const listener of appearanceListeners) listener();

      return current;
    },
    settings: (changed: (values: SettingsValues) => void) => listen(settingsListeners, changed),
    appearance: (changed: () => void) => listen(appearanceListeners, changed),
    close: () => {
      stop?.();
      stop = undefined;
    },
  };
};

/**
 * The one owner of the owner's settings files: config.json, which follows them to each machine
 * and may be a stow link into their dotfiles, and local.json, which stays on this one. It notices
 * edits made outside Visor, keeps the last values that read while the file doesn't, and patches
 * only what a save changes.
 */
export const openSettingsFiles = async (store: Pick<OwnedStore, 'db' | 'path' | 'access'>) => {
  const root = dirname(store.path);
  const place: SettingsPlace = { store, root, config: join(root, CONFIG), uid: ownerUid() };
  const load = createSettingsReader(place);
  const run = <T>(work: () => Promise<T>) => store.access.run(work);

  const listeners = createListeners(place, async () => {
    listeners.notify(await run(load));
  });

  listeners.notify(await run(load));

  return {
    read: async () => {
      const { revision, settings, projectsFolder } = await run(load);

      return { revision, settings: structuredClone(settings), projectsFolder };
    },
    /** Saves settings made against `revision`, each in its own file. */
    write: async (revision: number, values: SettingsValues) => {
      listeners.notify(await run(() => saveSettings(place, load, revision, values)));
    },
    /** Hears the saved settings after each change. Returns what stops it. */
    watch: listeners.settings,
    appearance: {
      read: async () => structuredClone((await run(load)).appearance),
      /** Saves what `change` makes of the current appearance, in one step with reading it. */
      update: async (change: (current: Appearance) => Appearance) =>
        structuredClone(
          listeners.notify(await run(() => saveAppearance(place, load, change))).appearance,
        ),
      /** Hears each change to the appearance. Returns what stops it. */
      watch: listeners.appearance,
      /**
       * Puts an appearance from before it lived in config.json there, unless the file already has
       * one. True once the file holds the appearance, so the old copy can go.
       */
      adopt: async (appearance: Appearance) => {
        const current = await run(async () => {
          const read = await load();

          return read.file?.contents.appearance === undefined && !read.problem
            ? saveAppearance(place, load, () => appearance)
            : read;
        });

        listeners.notify(current);

        return !current.problem;
      },
    },
    status: async (): Promise<SettingsFile> => {
      const { problem } = await run(load);

      return problem ? describe(place.config, problem) : { path: place.config };
    },
    close: listeners.close,
  };
};

export type SettingsFiles = Awaited<ReturnType<typeof openSettingsFiles>>;
