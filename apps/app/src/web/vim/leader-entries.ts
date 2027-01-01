import { chordLabel, definition, parseSequence } from '@visor/shared/navigation/keybindings';
import type { KeyAction } from '@visor/shared/navigation/keybindings';
import type { Command } from '@visor/ui/commands/registry';
import { chordMatches, isMac, keysFor } from '@visor/ui/keys/keymap';
import type { KeyPress } from '@visor/ui/keys/keymap';
import { chainLook, leaderLook } from '@visor/ui/vim/key-looks';
import type { KeyLook } from '@visor/ui/vim/key-looks';

import { LEADER, offered } from './useLeaderKeys';

type Entry = {
  action: KeyAction;
  keys: string[];
  label: string;
  look?: KeyLook;
  leads: boolean;
};

const following = (pressed: readonly KeyPress[], commands: readonly Command[], mac: boolean) =>
  LEADER.filter((item) => offered(item, commands)).flatMap((action) =>
    keysFor(action)
      .map(parseSequence)
      .flatMap((chords) =>
        chords &&
        chords.length > pressed.length &&
        pressed.every((press, index) => chordMatches(chords[index], press, mac))
          ? [{ action, chords }]
          : [],
      ),
  );

export const leaderEntries = (
  pressed: readonly KeyPress[],
  commands: readonly Command[],
  mac = isMac(),
): Entry[] => {
  const entries: Entry[] = [];

  for (const { action, chords } of following(pressed, commands, mac)) {
    const key = chordLabel(chords[pressed.length], mac);
    const { label, chain } = definition(action);
    const leads = chords.length > pressed.length + 1;
    const shown = leads ? (chain ?? label) : label;

    if (entries.some(({ keys }) => keys.includes(key))) continue;

    const same = entries.find((entry) => entry.label === shown && entry.leads === leads);

    if (same) same.keys.push(key);
    else {
      entries.push({
        action,
        keys: [key],
        label: shown,
        look: leads ? chainLook(chain) : leaderLook(action),
        leads,
      });
    }
  }

  return entries;
};

export const leaderTrail = (
  pressed: readonly KeyPress[],
  commands: readonly Command[],
  mac = isMac(),
) => {
  const [first] = following(pressed, commands, mac);

  return pressed.map((_, index) => {
    const key = chordLabel(first?.chords[index], mac);

    const group =
      index > 0 &&
      leaderEntries(pressed.slice(0, index), commands, mac).find(({ keys }) => keys.includes(key));

    return group ? group.label : key;
  });
};
