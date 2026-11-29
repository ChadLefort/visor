import { useCommands, useRegisteredCommands } from '@visor/ui/commands/registry';
import { useKeybindings } from '@visor/ui/keys/keymap';
import { WhichKey } from '@visor/ui/vim/WhichKey';
import { Keyboard } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import type { FC } from 'react';

import { SHOW_KEYS } from './command-ids';
import { leaderEntries } from './leader-entries';
import { useLeaderKeys } from './useLeaderKeys';
import { useVimNavigation } from './useVimNavigation';

const KeyGuide = lazy(() => import('./KeyGuide').then((module) => ({ default: module.KeyGuide })));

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
