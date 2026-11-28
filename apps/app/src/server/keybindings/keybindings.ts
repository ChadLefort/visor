import {
  type Keybindings,
  type KeybindingsInput,
  KeybindingsInputSchema,
  parseKeybindings,
  type VimInput,
  VimInputSchema,
} from '@visor/shared/keybindings';
import { parseRequest } from '@visor/shared/responses';

import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';

/** The owner's changes to the app's keys and whether Vim mode is on, shared by every device here. */
const keybindings = ownerDoc<{ bindings: Keybindings; vim?: boolean }>(
  'durable.keybindings',
  () => ({ bindings: {} }),
);

// A plain copy, so it still reads once the snapshot settles. Each saved action is checked again,
// so one renamed or removed since drops out without taking the rest with it.
export const readKeybindings = async (store: FeatureContext) => {
  const saved = (await keybindings.read(store))?.bindings ?? {};

  return Object.assign(
    {},
    ...Object.entries(saved).map(([action, keys]) => parseKeybindings({ [action]: [...keys] })),
  ) as Keybindings;
};

export const parseKeybindingsInput = (input: unknown) =>
  parseRequest(KeybindingsInputSchema, input, 'Provide keys every action can take.');

/** Replaces the owner's changes and returns them, defaults left out. */
export const saveKeybindings = async (options: FeatureContext, { bindings }: KeybindingsInput) => {
  await keybindings.write(options, (doc) => {
    doc.bindings = bindings;
  });

  return readKeybindings(options);
};

/** Whether the owner keeps Vim mode on, which every device here follows; unset until it's saved. */
export const readVim = async (store: FeatureContext) => (await keybindings.read(store))?.vim;

export const parseVimInput = (input: unknown) =>
  parseRequest(VimInputSchema, input, 'Say whether Vim mode is on.');

export const saveVim = async (options: FeatureContext, { enabled }: VimInput) => {
  await keybindings.write(options, (doc) => {
    doc.vim = enabled;
  });

  return (await readVim(options)) === true;
};
