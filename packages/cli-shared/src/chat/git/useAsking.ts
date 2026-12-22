import { useToast } from '@visor/cli-shared/components/Toast';
import type { GitAction, GitActionRequest, GitPreview } from '@visor/shared/git/git';
import { useEffect, useRef, useState } from 'react';

import { useChatStore } from '../screen/store';

export type Asking =
  | { kind: 'preview'; action: GitAction; preview?: GitPreview }
  | { kind: 'agent'; requests: readonly GitActionRequest[]; message: string }
  | { kind: 'failed'; title: string; message: string; retry?: GitAction };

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

  const show = (next: Asking) => {
    if (here.current) {
      setAsking(next);
      store.getState().open('git');
    } else if (next.kind !== 'preview') toast(next.message, 'error');

    return here.current;
  };

  return {
    asking,
    show,
    refuse: (request: GitActionRequest, message: string) => {
      const { overlay, open } = store.getState();

      if (!here.current) return toast(message, 'error');

      setAsking((current) => ({
        kind: 'agent',
        requests: [
          ...(overlay === 'git' && current?.kind === 'agent' ? current.requests : []),
          request,
        ],
        message,
      }));
      open('git');
    },
    answer: (action: GitAction, next: Asking) =>
      setAsking((current) =>
        current?.kind === 'preview' && current.action === action ? next : current,
      ),
  };
};
