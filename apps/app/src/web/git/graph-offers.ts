import type { GitAction, GitPreview } from '@visor/shared/git/git';
import type { GraphOption } from '@visor/shared/git/graph-drops';
import { useState } from 'react';

import type { GitActions } from './git-actions';
import type { GraphOffer, Point } from './graph-context';

type Stage =
  | { kind: 'choose'; options: GraphOption[] }
  | { kind: 'name'; build: (name: string) => GitAction }
  | { kind: 'checking'; action: GitAction }
  | { kind: 'preview'; action: GitAction; preview: GitPreview }
  | { kind: 'running'; action: GitAction }
  | { kind: 'agent'; action: GitAction; preview: GitPreview; message: string };

type Open = { at: Point; title: string; stage: Stage };

type Actions = Pick<GitActions, 'check' | 'confirmed'>;

export const useGraphOffers = (actions: Actions | undefined) => {
  const [open, setOpen] = useState<Open>();

  const choose = async (at: Point, title: string, action: GitAction) => {
    setOpen({ at, title, stage: { kind: 'checking', action } });

    const preview = await actions?.check(action);

    setOpen((now) => {
      if (now?.stage.kind !== 'checking' || now.stage.action !== action) return now;

      return preview ? { ...now, stage: { kind: 'preview', action, preview } } : undefined;
    });
  };

  const confirm = async (at: Open, action: GitAction, preview: GitPreview, override: boolean) => {
    setOpen({ ...at, stage: { kind: 'running', action } });

    const result = await actions?.confirmed(action, preview.confirm, override);

    if (result?.outcome !== 'refused') setOpen(undefined);
    else if (result.reason === 'agent-running') {
      setOpen({ ...at, stage: { kind: 'agent', action, preview, message: result.message } });
    } else await choose(at.at, at.title, action);
  };

  const offer = (asked: GraphOffer) => {
    if ('action' in asked) void choose(asked.at, asked.title, asked.action);
    else {
      setOpen({
        at: asked.at,
        title: asked.title,
        stage:
          'options' in asked
            ? { kind: 'choose', options: asked.options }
            : { kind: 'name', build: asked.naming },
      });
    }
  };

  return {
    offer,
    popover: open && {
      open,
      choose: (action: GitAction) => void choose(open.at, open.title, action),
      close: () => setOpen(undefined),
      confirm: (action: GitAction, preview: GitPreview, override = false) =>
        void confirm(open, action, preview, override),
    },
  };
};

export type PopoverState = NonNullable<ReturnType<typeof useGraphOffers>['popover']>;
