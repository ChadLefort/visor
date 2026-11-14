import { defineDoc } from '@earendil-works/pi-durable';
import {
  type Keybindings,
  type KeybindingsInput,
  KeybindingsInputSchema,
  parseKeybindings,
  type VimInput,
  VimInputSchema,
} from '@visor/shared/keybindings';
import { parseRequest } from '@visor/shared/responses';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import type { FeatureContext } from '@/server/runtime/feature-context';

/** The owner's changes to the app's keys and whether Vim mode is on, shared by every device here. */
const KeybindingsDoc = defineDoc<{ bindings: Keybindings; vim?: boolean }>({
  kind: 'durable.keybindings',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ bindings: {} }),
});

// A plain copy, so it still reads once the snapshot settles. Each saved action is checked again,
// so one renamed or removed since drops out without taking the rest with it.
export const readKeybindings = async ({ harness, root, context }: FeatureContext) => {
  const saved = (await harness().snapshot(KeybindingsDoc, root().id, context))?.bindings ?? {};

  return Object.assign(
    {},
    ...Object.entries(saved).map(([action, keys]) => parseKeybindings({ [action]: [...keys] })),
  ) as Keybindings;
};

export const parseKeybindingsInput = (input: unknown) =>
  parseRequest(KeybindingsInputSchema, input, 'Provide keys every action can take.');

/** Replaces the owner's changes and returns them, defaults left out. */
export const saveKeybindings = async (options: FeatureContext, { bindings }: KeybindingsInput) => {
  const root = options.root();

  await root.commit(async (tx) => {
    (await tx.doc(KeybindingsDoc, root.id)).bindings = bindings;
  }, options.context);

  return readKeybindings(options);
};

/** Whether the owner keeps Vim mode on, which every device here follows; unset until it's saved. */
export const readVim = async ({ harness, root, context }: FeatureContext) =>
  (await harness().snapshot(KeybindingsDoc, root().id, context))?.vim;

export const parseVimInput = (input: unknown) =>
  parseRequest(VimInputSchema, input, 'Say whether Vim mode is on.');

export const saveVim = async (options: FeatureContext, { enabled }: VimInput) => {
  const root = options.root();

  await root.commit(async (tx) => {
    (await tx.doc(KeybindingsDoc, root.id)).vim = enabled;
  }, options.context);

  return (await readVim(options)) === true;
};
