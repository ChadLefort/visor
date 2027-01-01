import { parseSequence } from '@visor/shared/navigation/keybindings';
import type { KeyAction, LeaderAction } from '@visor/shared/navigation/keybindings';
import type { LucideIcon } from 'lucide-react';
import { createContext, use, useEffect } from 'react';
import { createStore, useStore } from 'zustand';

import { chordMatches, isMac, keysFor } from '../keys/keymap';
import { KEY_OVERLAY, MODAL } from '../vim/dom';

type Shared = {
  id: string;
  label: string;
  keys?: KeyAction;
  leader?: LeaderAction;
  replaces?: string | readonly string[];
  // oxlint-disable-next-line visor/comments -- its keys do nothing in a dialog, which would go with what they change
  underDialogs?: false;
  // oxlint-disable-next-line visor/comments -- its keys come before what the page does with them, as rows and editors take arrows and Enter whatever else is held
  early?: true;
  run: () => void;
};

type Listed = { palette?: undefined; icon: LucideIcon };

type Unlisted = { palette: false; icon?: LucideIcon };

export type Command = Shared & (Listed | Unlisted);

const commands = new Map<string, Command>();
const listed = createStore<{ commands: Command[] }>()(() => ({ commands: [] }));

const replacedBy = ({ replaces }: Command) => [replaces ?? []].flat();

export const available = () => {
  const all = [...commands.values()];
  const replaced = new Set(all.flatMap(replacedBy));

  return all.filter(({ id }) => !replaced.has(id));
};

let pendingPublish = false;

const publish = () => {
  if (pendingPublish) return;

  pendingPublish = true;
  queueMicrotask(() => {
    pendingPublish = false;
    listed.setState({ commands: available() });
  });
};

const FIELD = '\u0000';
const ENTRY = '\u0001';

// oxlint-disable-next-line visor/comments -- off, a subtree registers none, as in a pane that isn't current
export const CommandScope = createContext(true);

export const useCommands = (all: Command[]) => {
  const list = use(CommandScope) ? all : [];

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

export const runCommand = (id: string) => {
  const command = available().find((item) => item.id === id || replacedBy(item).includes(id));

  command?.run();

  return Boolean(command);
};

// ⌘ on macOS, where Ctrl keeps its text-editing meaning; Ctrl everywhere else. In a shell off
// macOS, Ctrl letters belong to the shell, so only keys bound with Ctrl itself run there.
export const shortcutFor = (event: KeyboardEvent, shell = false) => {
  const mac = isMac();

  return available().find(
    ({ keys, early }) =>
      keys &&
      keysFor(keys).some((text) => {
        const [chord, ...rest] = parseSequence(text) ?? [];

        if (!chord || rest.length || !chordMatches(chord, event, mac)) return false;

        // oxlint-disable-next-line visor/comments -- shells have no use for Ctrl with Shift or Alt
        const free = early && (chord.shift || chord.alt);

        return !shell || mac || !chord.mod || free;
      }),
  );
};

export const hasShortcut = (event: KeyboardEvent, shell = false) =>
  Boolean(shortcutFor(event, shell));

export const runShortcut = (event: KeyboardEvent, shell = false) => {
  if (event.repeat) return false;

  if (event.target instanceof Element && event.target.closest('[role="alertdialog"]')) return false;

  const command = shortcutFor(event, shell);

  const covered =
    event.target instanceof Element && event.target.closest(`${MODAL}, ${KEY_OVERLAY}`);

  if (command?.underDialogs !== false || !covered) command?.run();

  return Boolean(command);
};
