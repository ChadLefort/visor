import { useQueryClient } from '@tanstack/react-query';
import type {
  GitAction,
  GitActionRequest,
  GitActionResult,
  GitPreview,
  GitTarget,
} from '@visor/shared/git/git';
import { toast } from '@visor/ui/toasts/toast';
import { useState } from 'react';

import { gitCalls, refreshGit } from './git-api';

const DIRECT = new Set<GitAction['kind']>(['stage', 'unstage', 'commit', 'continue']);

type Asking =
  | { kind: 'preview'; action: GitAction; preview: GitPreview }
  | { kind: 'agent'; request: GitActionRequest; message: string };

const runUndo = async (
  calls: ReturnType<typeof gitCalls>,
  client: ReturnType<typeof useQueryClient>,
  target: GitTarget,
  id: string,
) => {
  const result = await calls.undo(id).catch((error: unknown) => {
    toast.error("Couldn't undo it", { error });
  });

  if (result?.outcome === 'done') toast.success(result.message);
  else if (result) toast.error(result.message);

  void refreshGit(client, target);
};

export const useGitActions = (
  target: GitTarget,
  { onDone }: { onDone?: (action: GitAction) => void } = {},
) => {
  const client = useQueryClient();
  const calls = gitCalls(target);
  const [asking, setAsking] = useState<Asking>();
  const [pending, setPending] = useState(false);

  const settle = (result: GitActionResult, request: GitActionRequest) => {
    const { undo: entry } = result.outcome === 'done' ? result : {};

    if (result.outcome === 'done') {
      onDone?.(request.action);
      toast.success(
        result.message,
        entry
          ? { action: { label: 'Undo', onPress: () => void runUndo(calls, client, target, entry) } }
          : {},
      );
    } else if (result.outcome === 'refused' && result.reason === 'agent-running') {
      setAsking({ kind: 'agent', request, message: result.message });
    } else if (result.outcome === 'refused' && result.reason === 'changed') {
      toast.warning(result.message, { retry: () => void run(request.action) });
    } else if (result.outcome === 'refused' && result.reason === 'confirm') {
      void preview(request.action);
    } else if (result.outcome === 'failed') toast.error(result.message, { detail: result.output });
    else if (result.outcome === 'stopped') toast.info(result.message);
    else toast.warning(result.message);
  };

  const act = async (
    request: GitActionRequest,
    inPlace = false,
  ): Promise<GitActionResult | undefined> => {
    setPending(true);

    const result = await calls
      .act(request)
      .catch((error: unknown) => {
        toast.error("Couldn't run it", { error });

        return undefined;
      })
      .finally(() => setPending(false));

    void refreshGit(client, target);

    if (inPlace && result?.outcome === 'refused' && result.reason !== 'not-allowed') return result;

    if (result) settle(result, request);

    return result;
  };

  const preview = async (action: GitAction) => {
    try {
      const answer = await calls.preview(action);

      if (answer.refused && !answer.alternatives.length) {
        toast.info(answer.summary, { detail: answer.refused });
      } else setAsking({ kind: 'preview', action, preview: answer });
    } catch (error) {
      toast.error("Couldn't check what it would do", { error });
    }
  };

  const run = async (action: GitAction): Promise<GitActionResult | undefined> => {
    setAsking(undefined);

    if (DIRECT.has(action.kind)) return act({ action, override: false });

    await preview(action);

    return undefined;
  };

  const confirm = async () => {
    const current = asking;

    setAsking(undefined);

    if (current?.kind === 'preview') {
      await act({ action: current.action, confirm: current.preview.confirm, override: false });
    } else if (current?.kind === 'agent') await act({ ...current.request, override: true });
  };

  return {
    run,
    check: async (action: GitAction) =>
      calls.preview(action).catch((error: unknown) => {
        toast.error("Couldn't check what it would do", { error });
      }),
    confirmed: (action: GitAction, confirm: string | undefined, override = false) =>
      act({ action, ...(confirm ? { confirm } : {}), override }, true),
    dialogs: { asking, pending, close: () => setAsking(undefined), confirm, run },
  };
};

export type GitActions = ReturnType<typeof useGitActions>;
