import { useQueryClient } from '@tanstack/react-query';
import type {
  GitAction,
  GitActionRequest,
  GitActionResult,
  GitPreview,
  GitTarget,
} from '@visor/shared/git';
import { toast } from '@visor/ui/toast';
import { useState } from 'react';

import { gitCalls, refreshGit } from './git-api';

/** What runs without a preview: nothing is lost and history doesn't move. */
const DIRECT = new Set<GitAction['kind']>(['stage', 'unstage', 'commit', 'continue']);

type Asking =
  | { kind: 'preview'; action: GitAction; preview: GitPreview }
  | { kind: 'agent'; request: GitActionRequest; message: string };

/**
 * Runs the panel's Git actions the server's way: a preview first, with what it would lose and its
 * summary to confirm, then the action with that preview's token, and Undo in the toast when history
 * moved. An action refused because an agent is working asks before running anyway.
 */
export const useGitActions = (target: GitTarget) => {
  const client = useQueryClient();
  const calls = gitCalls(target);
  const [asking, setAsking] = useState<Asking>();
  const [pending, setPending] = useState(false);

  const undo = async (id: string) => {
    const result = await calls.undo(id).catch((error: unknown) => {
      toast.error("Couldn't undo it", { error });
    });

    if (result?.outcome === 'done') toast.success(result.message);
    else if (result) toast.error(result.message);

    void refreshGit(client, target);
  };

  const settle = (result: GitActionResult, request: GitActionRequest) => {
    const { undo: entry } = result.outcome === 'done' ? result : {};

    if (result.outcome === 'done')
      toast.success(
        result.message,
        entry ? { action: { label: 'Undo', onPress: () => void undo(entry) } } : {},
      );
    else if (result.outcome === 'refused' && result.reason === 'agent-running')
      setAsking({ kind: 'agent', request, message: result.message });
    else if (result.outcome === 'refused' && result.reason === 'changed')
      toast.warning(result.message, { retry: () => void run(request.action) });
    else if (result.outcome === 'refused' && result.reason === 'confirm')
      void preview(request.action);
    else if (result.outcome === 'failed') toast.error(result.message, { detail: result.output });
    // The panel's banner keeps the stop in view, so its toast passes rather than outlasting it.
    else if (result.outcome === 'stopped') toast.info(result.message);
    else toast.warning(result.message);
  };

  // In place, a refusal the caller can answer itself (an agent working, or a preview to take again)
  // comes back to it instead of opening a dialog.
  const act = async (request: GitActionRequest, inPlace = false) => {
    setPending(true);

    const result = await calls
      .act(request)
      .catch((error: unknown) => {
        toast.error("Couldn't run it", { error });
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

      // A refusal with alternatives, like a pull whose branches diverged, offers them instead.
      // Nothing failed: Git says why it won't, like a branch that already has it all.
      if (answer.refused && !answer.alternatives.length)
        toast.info(answer.summary, { detail: answer.refused });
      else setAsking({ kind: 'preview', action, preview: answer });
    } catch (error) {
      toast.error("Couldn't check what it would do", { error });
    }
  };

  const run = async (action: GitAction) => {
    setAsking(undefined);

    if (DIRECT.has(action.kind)) await act({ action, override: false });
    else await preview(action);
  };

  const confirm = async () => {
    if (asking?.kind === 'preview')
      await act({ action: asking.action, confirm: asking.preview.confirm, override: false });
    else if (asking?.kind === 'agent') await act({ ...asking.request, override: true });

    setAsking(undefined);
  };

  return {
    run,
    /** What an action would do, for a preview shown in place, or nothing once a toast says why not. */
    check: async (action: GitAction) =>
      calls.preview(action).catch((error: unknown) => {
        toast.error("Couldn't check what it would do", { error });
      }),
    /**
     * Runs an action previewed in place, with that preview's confirm, past a working agent when
     * `override`. Its refusals for a working agent or a stale preview come back to answer in place.
     */
    confirmed: (action: GitAction, confirm: string | undefined, override = false) =>
      act({ action, ...(confirm ? { confirm } : {}), override }, true),
    dialogs: { asking, pending, close: () => setAsking(undefined), confirm, run },
  };
};

export type GitActions = ReturnType<typeof useGitActions>;
