import {
  KeybindingsInputSchema,
  parseKeybindings,
  VimInputSchema,
} from '@visor/shared/navigation/keybindings';
import type { Keybindings, KeybindingsInput, VimInput } from '@visor/shared/navigation/keybindings';
import { parseRequest } from '@visor/shared/responses';

import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';

const keybindings = ownerDoc<{ bindings: Keybindings; vim?: boolean }>(
  'durable.keybindings',
  () => ({ bindings: {} }),
);

const parseSavedBindings = (saved: Keybindings | undefined) => {
  const bindings: Keybindings = {};

  for (const [action, keys] of Object.entries(saved ?? {})) {
    Object.assign(bindings, parseKeybindings({ [action]: [...keys] }));
  }

  return bindings;
};

// A plain copy, so it still reads once the snapshot settles. Each saved action is checked again,
// so one renamed or removed since drops out without taking the rest with it.
export const readKeybindings = async (store: FeatureContext) =>
  parseSavedBindings((await keybindings.read(store))?.bindings);

export const readKeybindingPreferences = async (store: FeatureContext) => {
  const doc = await keybindings.read(store);

  return {
    keybindings: parseSavedBindings(doc?.bindings),
    vim: doc?.vim,
  };
};

export const parseKeybindingsInput = (input: unknown) =>
  parseRequest(KeybindingsInputSchema, input, 'Provide keys every action can take.');

export const saveKeybindings = async (options: FeatureContext, { bindings }: KeybindingsInput) => {
  await keybindings.write(options, (doc) => {
    doc.bindings = bindings;
  });

  return readKeybindings(options);
};

export const readVim = async (store: FeatureContext) => (await keybindings.read(store))?.vim;

export const parseVimInput = (input: unknown) =>
  parseRequest(VimInputSchema, input, 'Say whether Vim mode is on.');

export const saveVim = async (options: FeatureContext, { enabled }: VimInput) => {
  await keybindings.write(options, (doc) => {
    doc.vim = enabled;
  });

  return (await readVim(options)) === true;
};
