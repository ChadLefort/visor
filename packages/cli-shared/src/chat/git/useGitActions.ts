import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { actionVerb, ASKED, runsDirectly } from '@visor/shared/git/action-words';
import type { GitAction, GitActionRequest, GitActionResult, GitAsk } from '@visor/shared/git/git';
import { useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import { gitActions } from '../backend/actions';
import { GIT_READS, gitReadKey } from '../backend/query-keys';
import { useRun } from '../conversation/useRun';
import { movesFiles } from './changed-files';
import { useAsking } from './useAsking';

type SettleOptions = Pick<ReturnType<typeof useAsking>, 'show' | 'refuse'> & {
  preview: (action: GitAction) => boolean;
  onDone: (action: GitAction) => void;
};

const useSettle = ({ show, refuse, preview, onDone }: SettleOptions) => {
  const { toast } = useToast();
  const [undo, setUndo] = useState<string>();

  const settle = (result: GitActionResult, request: GitActionRequest) => {
    const { message } = result;
    const reason = result.outcome === 'refused' ? result.reason : undefined;
    const title = `Couldn't ${actionVerb(request.action).toLowerCase()}`;

    if (result.outcome === 'done') {
      if (result.undo) setUndo(result.undo);

      onDone(request.action);

      if (movesFiles(request.action.kind)) return;

      toast(result.undo ? `${message} Press u to undo it.` : message);
    } else if (reason === 'agent-running') {
      refuse(request, message);
    } else if (reason === 'changed') {
      show({ kind: 'failed', title, message, retry: request.action });
    } else if (result.outcome === 'failed') {
      show({ kind: 'failed', title, message: result.output || message });
    } else if (reason !== 'confirm' || !preview(request.action)) toast(message, 'info');
  };

  return { undo, setUndo, settle };
};

type AsidesOptions = {
  calls: ReturnType<typeof gitActions>;
  refresh: () => Promise<unknown>;
  undo?: string;
  setUndo: Dispatch<SetStateAction<string | undefined>>;
};

const useAsides = ({ calls, refresh, undo, setUndo }: AsidesOptions) => {
  const { toast } = useToast();
  const attempt = useRun();
  const undoing = useRef(false);

  const undoIt = (id: string) => {
    if (undoing.current) return;

    undoing.current = true;
    attempt(async () => {
      const result = await calls.undo(id).finally(() => {
        undoing.current = false;
      });

      const over =
        result.outcome === 'done' || (result.outcome === 'refused' && result.reason === 'changed');

      if (over) setUndo((current) => (current === id ? undefined : current));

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

type Settle = ReturnType<typeof useSettle>['settle'];

const useLine = (
  calls: AsidesOptions['calls'],
  settle: Settle,
  refresh: AsidesOptions['refresh'],
) => {
  const { toast } = useToast();
  const [pending, setPending] = useState<readonly GitAction['kind'][]>([]);
  const line = useRef<Promise<unknown>>(undefined);

  const act = (request: GitActionRequest) => {
    setPending((kinds) => [...kinds, request.action.kind]);

    line.current = Promise.resolve(line.current).then(() =>
      calls
        .act(request)
        .then((result) => settle(result, request))
        .catch((error: unknown) => toast(errorMessage(error), 'error'))
        .finally(() => {
          setPending((kinds) => kinds.slice(1));
          void refresh();
        }),
    );
  };

  return { act, pending };
};

export const useGitActions = (chat: string, onDone: (action: GitAction) => void) => {
  const { chats } = useApp();
  const client = useQueryClient();
  const calls = gitActions(chats, chat);
  const { asking, show, refuse, answer } = useAsking();

  const preview = (action: GitAction) => {
    calls.preview(action).then(
      (answered) => answer(action, { kind: 'preview', action, preview: answered }),
      (error: unknown) =>
        answer(action, {
          kind: 'failed',
          title: "Couldn't check what it would do",
          message: errorMessage(error),
        }),
    );

    return show({ kind: 'preview', action });
  };

  const { undo, setUndo, settle } = useSettle({ show, refuse, preview, onDone });

  const refresh = () =>
    Promise.all(
      GIT_READS.map((read) => client.invalidateQueries({ queryKey: gitReadKey(read, chat) })),
    );

  const { act, pending } = useLine(calls, settle, refresh);
  const asides = useAsides({ calls, refresh, undo, setUndo });

  const run = (action: GitAction) => {
    if (runsDirectly(action)) act({ action, override: false });
    else preview(action);
  };

  const confirm = () => {
    if (asking?.kind === 'agent') {
      for (const request of asking.requests) act({ ...request, override: true });
    } else if (asking?.kind === 'preview' && asking.preview) {
      act({ action: asking.action, confirm: asking.preview.confirm, override: false });
    }
  };

  return {
    asking,
    running: pending[0],
    committing: pending.includes('commit'),
    run,
    confirm,
    ...asides,
  };
};
