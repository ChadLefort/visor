import { preloadable } from '@visor/ui/preloadable';
import { useVimPreference } from '@visor/ui/vim/preference';
import { Suspense, useEffect, useRef, useState } from 'react';
import type { FC } from 'react';

import { watchRows } from './watch-rows';
import type { Peek } from './watch-rows';

const PeekCard = preloadable(() => import('./PeekCard').then((module) => module.PeekCard));

type SidebarPeekProps = { sidebar: HTMLElement | null; onSelect: (key: string) => void };

export const SidebarPeek: FC<SidebarPeekProps> = ({ sidebar, onSelect }) => {
  const [peek, setPeek] = useState<Peek>();
  const card = useRef<HTMLElement>(null);
  const closing = useRef<() => void>(undefined);
  const vim = useVimPreference();

  useEffect(() => {
    if (!sidebar) return;

    const watch = watchRows({ sidebar, card: () => card.current, vim, show: setPeek });

    closing.current = watch.close;

    return watch.stop;
  }, [sidebar, vim]);

  return (
    peek && (
      <Suspense>
        <PeekCard ref={card} peek={peek} onClose={() => closing.current?.()} onSelect={onSelect} />
      </Suspense>
    )
  );
};
