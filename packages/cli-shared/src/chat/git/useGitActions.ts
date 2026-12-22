import {
  hashKey,
  skipToken,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { MutationState } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { actionVerb, ASKED, runsDirectly } from '@visor/shared/git/action-words';
import type { GitAction, GitActionRequest, GitActionResult, GitAsk } from '@visor/shared/git/git';

import { gitActions } from '../backend/actions';
import { GIT_READS, gitActionKey, gitReadKey } from '../backend/query-keys';
import { useRun } from '../conversation/useRun';
import { movesFiles } from './changed-files';
import { useAsking } from './useAsking';

const undoKey = (chat: string) => ['chat', 'git-undo', chat] as const;

const useUndo = (chat: string) => {
  const client = useQueryClient();
  const queryKey = undoKey(chat);

  const { data } = useQuery<string | null>({ queryKey, queryFn: skipToken, gcTime: Infinity });

  return {
    undo: data ?? undefined,
    keepUndo: (id: string) => client.setQueryData<string | null>(queryKey, id),
    dropUndo: (id: string) =>
      client.setQueryData<string | null>(queryKey, (current) => (current === id ? null : current)),
  };
};

type Undo = ReturnType<typeof useUndo>;

type SettleOptions = Pick<ReturnType<typeof useAsking>, 'show' | 'refuse'> & {
  keepUndo: Undo['keepUndo'];
  preview: (action: GitAction) => boolean;
  onDone: (action: GitAction) => void;
};

const useSettle = ({ show, refuse, preview, onDone, keepUndo }: SettleOptions) => {
  const { toast } = useToast();

  return (result: GitActionResult, request: GitActionRequest) => {
    const { message } = result;
    const reason = result.outcome === 'refused' ? result.reason : undefined;
    const title = `Couldn't ${actionVerb(request.action).toLowerCase()}`;

    if (result.outcome === 'done') {
      if (result.undo) keepUndo(result.undo);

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
};

type AsidesOptions = Pick<Undo, 'undo' | 'dropUndo'> & {
  chat: string;
  calls: ReturnType<typeof gitActions>;
  refresh: () => Promise<unknown>;
};

const useAsides = ({ chat, calls, refresh, undo, dropUndo }: AsidesOptions) => {
  const { toast } = useToast();
  const attempt = useRun();
  const client = useQueryClient();
  const mutationKey = undoKey(chat);

  const { mutate } = useMutation({
    mutationKey,
    mutationFn: (id: string) => calls.undo(id),
    onSuccess: (result, id) => {
      const over =
        result.outcome === 'done' || (result.outcome === 'refused' && result.reason === 'changed');

      if (over) dropUndo(id);

      toast(result.message, result.outcome === 'done' ? 'success' : 'error');
      void refresh();
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  const undoIt = (id: string) => {
    if (client.isMutating({ mutationKey }) === 0) mutate(id);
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

type LineOptions = Pick<AsidesOptions, 'chat' | 'calls' | 'refresh'> & {
  settle: ReturnType<typeof useSettle>;
};

const useLine = ({ chat, calls, settle, refresh }: LineOptions) => {
  const { toast } = useToast();
  const mutationKey = gitActionKey(chat);

  const { mutate } = useMutation({
    mutationKey,
    scope: { id: hashKey(mutationKey) },
    mutationFn: (request: GitActionRequest) => calls.act(request),
    onSuccess: settle,
    onError: (error) => toast(errorMessage(error), 'error'),
    onSettled: () => {
      void refresh();
    },
  });

  const pending = useMutationState<MutationState<unknown, Error, GitActionRequest>>({
    filters: { mutationKey, status: 'pending' },
  });

  return { act: mutate, pending: pending.flatMap(({ variables }) => variables?.action.kind ?? []) };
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

  const { undo, keepUndo, dropUndo } = useUndo(chat);
  const settle = useSettle({ show, refuse, preview, onDone, keepUndo });

  const refresh = () =>
    Promise.all(
      GIT_READS.map((read) => client.invalidateQueries({ queryKey: gitReadKey(read, chat) })),
    );

  const { act, pending } = useLine({ chat, calls, settle, refresh });
  const asides = useAsides({ chat, calls, refresh, undo, dropUndo });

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
