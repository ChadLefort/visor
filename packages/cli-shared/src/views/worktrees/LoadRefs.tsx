import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { listRefs } from '@visor/cli-shared/features/worktrees/git';
import { useEffect, useEffectEvent } from 'react';

export type LoadRefsProps = {
  repo: string;
  scope: 'local' | 'origin';
  onLoaded: (refs: string[]) => void;
  onError: (msg: string) => void;
};

export const LoadRefs = ({ repo, scope, onLoaded, onError }: LoadRefsProps) => {
  const finish = useEffectEvent((refs: string[]) => {
    if (refs.length === 0) onError(`No ${scope} branches available in ${repo}`);
    else onLoaded(refs);
  });

  useEffect(() => {
    void listRefs(repo, scope).then(finish);
  }, [repo, scope]);

  return <PaneLoader label={`Loading ${scope} branches...`} />;
};
