import { useCommands, useRegisteredCommands } from '@visor/ui/commands/registry';
import { useKeybindings } from '@visor/ui/keys/keymap';
import { WhichKey } from '@visor/ui/vim/WhichKey';
import { Keyboard } from 'lucide-react';
import { type FC, lazy, Suspense, useState } from 'react';

import { SHOW_KEYS } from './command-ids';
import { leaderEntries } from './leader-entries';
import { useLeaderKeys } from './useLeaderKeys';
import { useVimNavigation } from './useVimNavigation';

const KeyGuide = lazy(() => import('./KeyGuide').then((module) => ({ default: module.KeyGuide })));

/**
 * Leader keys, and which-key in the bottom right corner once a binding has started: the keys that
 * can come next. It fades in after a moment, so a quick Space e never flashes it. Space ? and the
 * palette open the guide to every key.
 */
export const LeaderKeys: FC = () => {
  const pending = useLeaderKeys();
  const commands = useRegisteredCommands();
  const [guide, setGuide] = useState(false);
  const [mounted, setMounted] = useState(false);

  useKeybindings();
  useCommands([
    {
      id: SHOW_KEYS,
      leader: 'leader.keys' as const,
      label: 'Show all keys',
      icon: Keyboard,
      run: () => {
        setMounted(true);
        setGuide(true);
      },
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
      {mounted && (
        <Suspense fallback={null}>
          <KeyGuide isOpen={guide} onOpenChange={setGuide} />
        </Suspense>
      )}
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
