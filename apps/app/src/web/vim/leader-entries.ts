import {
  type Chord,
  chordLabel,
  definition,
  type KeyAction,
  parseSequence,
} from '@visor/shared/keybindings';
import type { Command } from '@visor/ui/commands/registry';
import { chordMatches, isMac, type KeyPress, keysFor } from '@visor/ui/keys/keymap';
import { chainLook, type KeyLook, shortcutLook } from '@visor/ui/vim/key-looks';

import { LEADER, leaderCommand, offered } from './useLeaderKeys';

type Entry = { action: KeyAction; key: string; label: string; look?: KeyLook; leads?: boolean };

// A key's own command has an icon, and it takes the color of the keys it sits among.
const entryLook = (action: KeyAction, commands: readonly Command[]): KeyLook | undefined => {
  const chain = chainLook(definition(action).chain);
  const icon = leaderCommand(action, commands)?.icon;

  if (!icon) return chain ?? shortcutLook(definition(action).runs);

  return { icon, color: chain?.color ?? 'var(--info)' };
};

/** The keys that can follow `pressed`, and what each runs or leads to. */
export const leaderEntries = (
  pressed: readonly KeyPress[],
  commands: readonly Command[],
  mac = isMac(),
): Entry[] => {
  const entries: Entry[] = [];

  for (const action of LEADER.filter((item) => offered(item, commands)))
    for (const chords of keysFor(action).map(parseSequence)) {
      if (!chords || chords.length <= pressed.length) continue;

      if (!pressed.every((press, index) => chordMatches(chords[index] as Chord, press, mac)))
        continue;

      const key = chordLabel(chords[pressed.length] as Chord, mac);
      const { label, chain } = definition(action);
      const leads = chords.length > pressed.length + 1;

      // Keys that share a start are one line until that start is pressed.
      if (!leads) entries.push({ action, key, label, look: entryLook(action, commands) });
      else if (!entries.some((entry) => entry.key === key))
        entries.push({ action, key, label: chain ?? label, look: chainLook(chain), leads: true });
    }

  return entries;
};
