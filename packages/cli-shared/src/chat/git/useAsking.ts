import { useToast } from '@visor/cli-shared/components/Toast';
import type { GitAction, GitActionRequest, GitPreview } from '@visor/shared/git/git';
import { useEffect, useRef, useState } from 'react';

import { useChatStore } from '../screen/store';

export type Asking =
  | { kind: 'preview'; action: GitAction; preview?: GitPreview }
  | { kind: 'agent'; request: GitActionRequest; message: string }
  | { kind: 'failed'; title: string; message: string };

export const useAsking = () => {
  const store = useChatStore();
  const { toast } = useToast();
  const [asking, setAsking] = useState<Asking>();
  const here = useRef(false);

  useEffect(() => {
    here.current = true;

    return () => {
      here.current = false;
    };
  }, []);

  return {
    asking,
    show: (next: Asking) => {
      if (here.current) {
        setAsking(next);
        store.getState().open('git');
      } else if (next.kind !== 'preview') toast(next.message, 'error');
    },
    answer: (action: GitAction, next: Asking) =>
      setAsking((current) =>
        current?.kind === 'preview' && current.action === action ? next : current,
      ),
  };
};
