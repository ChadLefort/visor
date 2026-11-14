import { useCommands, useRegisteredCommands } from '@visor/ui/commands/registry';
import { useKeybindings } from '@visor/ui/keys/keymap';
import { WhichKey } from '@visor/ui/vim/WhichKey';
import { Keyboard } from 'lucide-react';
import { type FC, useState } from 'react';

import { SHOW_KEYS } from './command-ids';
import { KeyGuide } from './KeyGuide';
import { leaderEntries } from './leader-entries';
import { useLeaderKeys } from './useLeaderKeys';
import { useVimNavigation } from './useVimNavigation';

/**
 * Leader keys, and which-key in the bottom right corner once a binding has started: the keys that
 * can come next. It fades in after a moment, so a quick Space e never flashes it. Space ? and the
 * palette open the guide to every key.
 */
export const LeaderKeys: FC = () => {
  const pending = useLeaderKeys();
  const commands = useRegisteredCommands();
  const [guide, setGuide] = useState(false);

  useKeybindings();
  useCommands([
    {
      id: SHOW_KEYS,
      leader: 'leader.keys' as const,
      label: 'Show all keys',
      icon: Keyboard,
      run: () => setGuide(true),
    },
  ]);

  const entries = pending ? leaderEntries(pending, commands) : [];

  return (
    <>
      <WhichKey
        entries={entries.map(({ action, key, ...entry }) => ({
          id: `${action} ${key}`,
          key,
          ...entry,
        }))}
      />
      <KeyGuide isOpen={guide} onOpenChange={setGuide} />
    </>
  );
};

/**
 * The app's keys: Vim navigation with the leader keys inside it. A child's effects run before its
 * parent's, so the leader keys are heard before Vim navigation's.
 */
export const AppKeys: FC = () => {
  useVimNavigation();

  return <LeaderKeys />;
};
