import { useWorkerPool, WorkerPoolContext } from '@pierre/diffs/react';
import { getOrCreateWorkerPoolSingleton } from '@pierre/diffs/worker';
import { currentSyntaxTheme, useSyntaxTheme } from '@visor/ui/themes/syntax';
import { useEffect, useState } from 'react';
import type { FC, ReactNode } from 'react';

import { highlightOptions, WORKER_OPTIONS } from './pierre';

const useWorkerSyntaxTheme = () => {
  const pool = useWorkerPool();
  const { theme } = useSyntaxTheme();

  useEffect(() => {
    void pool?.setRenderOptions({ theme }).catch(reportError);
  }, [pool, theme]);
};

const WorkerSyntaxTheme = () => {
  useWorkerSyntaxTheme();

  return null;
};

type DiffWorkerPoolProps = { children: ReactNode };

export const DiffWorkerPool: FC<DiffWorkerPoolProps> = ({ children }) => {
  const [pool] = useState(() =>
    typeof window === 'undefined'
      ? undefined
      : getOrCreateWorkerPoolSingleton({
          poolOptions: WORKER_OPTIONS,
          highlighterOptions: highlightOptions(currentSyntaxTheme()),
        }),
  );

  return (
    <WorkerPoolContext value={pool}>
      <WorkerSyntaxTheme />
      {children}
    </WorkerPoolContext>
  );
};
