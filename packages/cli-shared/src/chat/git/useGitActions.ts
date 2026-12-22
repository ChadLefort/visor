import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { actionVerb, ASKED, runsDirectly } from '@visor/shared/git/action-words';
import type { GitAction, GitActionRequest, GitActionResult, GitAsk } from '@visor/shared/git/git';
import { useRef, useState } from 'react';

import { gitActions } from '../backend/actions';
import { useRun } from '../conversation/useRun';
import { movesFiles } from './changed-files';
import { useAsking } from './useAsking';

const READS = ['git', 'diff', 'history', 'new-file'];

const useSettle = (
  show: ReturnType<typeof useAsking>['show'],
  onDone: (action: GitAction) => void,
) => {
  const { toast } = useToast();
  const [undo, setUndo] = useState<string>();

  const settle = (result: GitActionResult, request: GitActionRequest) => {
    const { message } = result;

    if (result.outcome === 'done') {
      setUndo(result.undo);
      onDone(request.action);

      if (movesFiles(request.action.kind)) return;

      toast(result.undo ? `${message} Press u to undo it.` : message);
    } else if (result.outcome === 'refused' && result.reason === 'agent-running') {
      show({ kind: 'agent', request, message });
    } else if (result.outcome === 'failed') {
      const title = `Couldn't ${actionVerb(request.action).toLowerCase()}`;

      show({ kind: 'failed', title, message: result.output || message });
    } else toast(message, 'info');
  };

  return { undo, setUndo, settle };
};

type AsidesOptions = {
  calls: ReturnType<typeof gitActions>;
  refresh: () => Promise<unknown>;
  undo?: string;
  setUndo: (undo?: string) => void;
};

const useAsides = ({ calls, refresh, undo, setUndo }: AsidesOptions) => {
  const { toast } = useToast();
  const attempt = useRun();

  const undoIt = (id: string) => {
    setUndo(undefined);
    attempt(async () => {
      const result = await calls.undo(id);

      toast(result.message, result.outcome === 'done' ? 'success' : 'error');

      await refresh();
    });
  };

  return {
    undoLast: undo === undefined ? undefined : () => undoIt(undo),
    ask: (asked: GitAsk) =>
      attempt(async () => {
        await calls.ask(asked);
        toast(ASKED[asked.intent]);
      }),
  };
};

export const useGitActions = (chat: string, onDone: (action: GitAction) => void) => {
  const { chats } = useApp();
  const client = useQueryClient();
  const { toast } = useToast();
  const calls = gitActions(chats, chat);
  const { asking, show, answer } = useAsking();
  const { undo, setUndo, settle } = useSettle(show, onDone);
  const [running, setRunning] = useState<GitAction['kind']>();
  const line = useRef<Promise<unknown>>(undefined);

  const refresh = () =>
    Promise.all(READS.map((name) => client.invalidateQueries({ queryKey: ['chat', name, chat] })));

  const asides = useAsides({ calls, refresh, undo, setUndo });

  const act = (request: GitActionRequest) => {
    line.current = Promise.resolve(line.current).then(() => {
      setRunning(request.action.kind);

      return calls
        .act(request)
        .then((result) => settle(result, request))
        .catch((error: unknown) => toast(errorMessage(error), 'error'))
        .finally(() => {
          setRunning(undefined);
          void refresh();
        });
    });
  };

  const run = (action: GitAction) => {
    if (runsDirectly(action)) return act({ action, override: false });

    show({ kind: 'preview', action });

    calls.preview(action).then(
      (preview) => answer(action, { kind: 'preview', action, preview }),
      (error: unknown) =>
        answer(action, {
          kind: 'failed',
          title: "Couldn't check what it would do",
          message: errorMessage(error),
        }),
    );
  };

  const confirm = () => {
    if (asking?.kind === 'agent') act({ ...asking.request, override: true });
    else if (asking?.kind === 'preview' && asking.preview) {
      act({ action: asking.action, confirm: asking.preview.confirm, override: false });
    }
  };

  return { asking, running, run, confirm, ...asides };
};
