import { useWorkerPool } from '@pierre/diffs/react';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { useEffect } from 'react';

const useWorkerSyntaxTheme = () => {
  const pool = useWorkerPool();
  const { theme } = useSyntaxTheme();

  useEffect(() => {
    // The pool already ignores being shut down, so what's left is a theme that didn't load.
    void pool?.setRenderOptions({ theme }).catch(reportError);
  }, [pool, theme]);
};

export const WorkerSyntaxTheme = () => {
  useWorkerSyntaxTheme();

  return null;
};
