import { lstat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { Appearance } from '@visor/shared/appearance/themes';
import { isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { settingsFileProblem } from '@visor/shared/settings/settings-file';
import type { SettingsFile } from '@visor/shared/settings/settings-file';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { OwnedStore } from '~/server/database/owned-store';

import { ConfigFileError, patchConfig, writeConfigFile } from './config-file';
import { readLocalFile, writeLocalFile } from './local-file';
import { CONFIG_FILE, LOCAL_FILE } from './machine-settings';
import { portableSettings, splitSettings } from './scope';
import { createSettingsReader, describe } from './settings-reader';
import type { Loaded, SettingsPlace } from './settings-reader';
import { watchSettingsFiles } from './settings-watch';

type Load = () => Promise<Loaded>;

const ownerUid = () => {
  const uid = process.getuid?.();

  if (uid === undefined) throw new Error('File settings require an OS filesystem owner.');

  return uid;
};

export const createSettingsFiles = async (database: string, values: SettingsValues) => {
  const uid = ownerUid();
  const root = dirname(database);

  if ((await readLocalFile(root, uid)) === undefined) {
    await writeLocalFile(root, uid, splitSettings(values).local);
  }

  const existing = await lstat(join(root, CONFIG_FILE)).then(
    () => true,
    (error: unknown) => {
      if (isMissing(error)) return false;

      throw error;
    },
  );

  if (!existing) {
    await writeConfigFile(
      join(root, CONFIG_FILE),
      uid,
      patchConfig('', 'settings', {}, portableSettings(values)),
    );
  }
};

// Refuse saves while config.json has an error so the owner's in-progress edit isn't overwritten.
const readable = ({ config }: SettingsPlace, current: Loaded) => {
  if (current.problem || !current.file) {
    throw new RequestError(
      'settings-file-invalid',
      `Settings can't be saved until their files read. ${settingsFileProblem(
        describe(config, current.problem ?? new ConfigFileError("It doesn't read.")),
      )}`,
    );
  }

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

  if (current.revision !== revision) {
    throw new RequestError('settings-conflict', 'Settings changed. Reload before saving.');
  }

  const before = splitSettings(current.settings);
  const after = splitSettings(values);

  if (!Bun.deepEquals(before.local, after.local)) {
    await writeLocalFile(place.root, place.uid, after.local);
  }

  const text = patchConfig(
    file.text,
    'settings',
    { ...file.contents.settings, ...before.portable },
    after.portable,
  );

  if (text !== file.text) await writeConfigFile(place.config, place.uid, text, file.stats);

  return load();
};

const WrittenSchema = z.catch(JsonObjectSchema, () => ({}));

const saveAppearance = async (
  place: SettingsPlace,
  load: Load,
  change: (current: Appearance) => Appearance,
) => {
  const current = await load();
  const file = readable(place, current);
  const written = z.parse(WrittenSchema, file.contents.appearance);

  const text = patchConfig(
    file.text,
    'appearance',
    { ...written, ...current.appearance },
    change(current.appearance),
  );

  if (text !== file.text) await writeConfigFile(place.config, place.uid, text, file.stats);

  return load();
};

const createListeners = (place: SettingsPlace, settle: () => Promise<void>) => {
  const settingsListeners = new Set<(values: SettingsValues) => void>();
  const appearanceListeners = new Set<() => void>();
  let heard: Pick<Loaded, 'revision' | 'appearance' | 'problem'> | undefined;
  let stop: (() => void) | undefined;

  const listen = <T>(listeners: Set<T>, listener: T) => {
    listeners.add(listener);
    stop ??= watchSettingsFiles(place.root, { config: CONFIG_FILE, local: LOCAL_FILE }, settle);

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

      heard = {
        revision: current.revision,
        appearance: current.appearance,
        problem: current.problem,
      };

      const mended = before?.problem && !current.problem;

      if (before && (mended || before.revision !== current.revision)) {
        for (const listener of settingsListeners) listener(current.settings);
      }

      if (before && !Bun.deepEquals(before.appearance, current.appearance)) {
        for (const listener of appearanceListeners) listener();
      }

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

export const openSettingsFiles = async (store: Pick<OwnedStore, 'db' | 'path' | 'access'>) => {
  const root = dirname(store.path);
  const place: SettingsPlace = { store, root, config: join(root, CONFIG_FILE), uid: ownerUid() };
  const load = createSettingsReader(place);
  const run = <T>(work: () => Promise<T>) => store.access.run(work);

  const listeners = createListeners(place, async () => {
    listeners.notify(await run(load));
  });

  listeners.notify(await run(load));

  const saved = async (save: () => Promise<Loaded>) => {
    try {
      return listeners.notify(await run(save));
    } catch (error) {
      listeners.notify(await run(load));

      throw error;
    }
  };

  return {
    read: async () => {
      const { revision, settings } = await run(load);

      return { revision, settings: structuredClone(settings) };
    },
    write: async (revision: number, values: SettingsValues) => {
      await saved(() => saveSettings(place, load, revision, values));
    },
    watch: listeners.settings,
    appearance: {
      read: async () => structuredClone((await run(load)).appearance),
      update: async (change: (current: Appearance) => Appearance) =>
        structuredClone((await saved(() => saveAppearance(place, load, change))).appearance),
      watch: listeners.appearance,
    },
    status: async (): Promise<SettingsFile> => {
      const { problem } = await run(load);

      return problem ? describe(place.config, problem) : { path: place.config };
    },
    close: listeners.close,
  };
};

export type SettingsFiles = Awaited<ReturnType<typeof openSettingsFiles>>;
