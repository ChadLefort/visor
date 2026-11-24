import { type KeyAction, type LeaderAction, parseSequence } from '@visor/shared/keybindings';
import type { LucideIcon } from 'lucide-react';
import { useEffect } from 'react';
import { createStore, useStore } from 'zustand';

import { chordMatches, isMac, keysFor } from '../keys/keymap';

export type Command = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** The keymap action whose keys run it. */
  keys?: KeyAction;
  leader?: LeaderAction;
  /** The commands this stands in for while it's mounted, in the palette and on its keys. */
  replaces?: string | readonly string[];
  /** Left out of the palette, like a pane jump, which has nowhere to land while the palette is open. */
  palette?: false;
  run: () => void;
};

const commands = new Map<string, Command>();
// What's listed, which changes only when a command mounts, unmounts or is renamed.
const listed = createStore<{ commands: Command[] }>()(() => ({ commands: [] }));

const replacedBy = ({ replaces }: Command) => [replaces ?? []].flat();

export const withoutReplaced = (all: Command[]) => {
  const replaced = new Set(all.flatMap(replacedBy));

  return all.filter(({ id }) => !replaced.has(id));
};

export const available = () => withoutReplaced([...commands.values()]);

const publish = () => listed.setState({ commands: available() });

const FIELD = '\u0000';
const ENTRY = '\u0001';

// Mounted components offer what they can do right now; shortcuts and the palette read that set.
export const useCommands = (list: Command[]) => {
  // Handlers change every render; only a new id, label or shortcut changes what's listed.
  useEffect(() => {
    for (const command of list) commands.set(command.id, command);
  });

  const signature = list
    .map((command) =>
      [
        command.id,
        command.label,
        command.keys ?? '',
        command.leader ?? '',
        command.replaces ?? '',
      ].join(FIELD),
    )
    .join(ENTRY);

  useEffect(() => {
    publish();

    return () => {
      for (const entry of signature.split(ENTRY)) commands.delete(entry.split(FIELD)[0] ?? '');

      publish();
    };
  }, [signature]);
};

export const useRegisteredCommands = () => useStore(listed, (state) => state.commands);

// A command standing in for this one runs instead, as it does for its keys.
export const runCommand = (id: string) => {
  const command = available().find((item) => item.id === id || replacedBy(item).includes(id));

  command?.run();

  return Boolean(command);
};

// ⌘ on macOS, where Ctrl keeps its text-editing meaning; Ctrl everywhere else. In a shell off
// macOS, Ctrl letters belong to the shell, so only keys bound with Ctrl itself run there.
const shortcutFor = (event: KeyboardEvent, shell = false) => {
  const mac = isMac();

  return available().find(
    ({ keys }) =>
      keys &&
      keysFor(keys).some((text) => {
        const [chord, ...rest] = parseSequence(text) ?? [];

        return (
          chord && !rest.length && chordMatches(chord, event, mac) && !(shell && !mac && chord.mod)
        );
      }),
  );
};

/** Whether a mounted command's shortcut is this key, like Ctrl+K for Search code off macOS. */
export const hasShortcut = (event: KeyboardEvent) => Boolean(shortcutFor(event));

export const runShortcut = (event: KeyboardEvent, shell = false) => {
  if (event.repeat) return false;

  // Confirmations keep their keys; everywhere else a shortcut runs, so it can close what it opened.
  if (event.target instanceof Element && event.target.closest('[role="alertdialog"]')) return false;

  const command = shortcutFor(event, shell);

  command?.run();

  return Boolean(command);
};
