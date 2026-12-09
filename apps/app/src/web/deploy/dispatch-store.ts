import type {
  DeployDone,
  DeployEvent,
  DeployPlan,
  DeployResult,
  DeploySelection,
} from '@visor/shared/cli/deploy';
import { ApiError, errorText } from '@visor/ui/api';
import { createStore } from 'zustand';

import { dispatchDeploy } from './queries';

export type Dispatching = { results: DeployResult[]; done?: DeployDone; error?: string };

type DispatchState = {
  selection?: DeploySelection;
  plan?: DeployPlan;
  dispatching?: Dispatching;
  running: boolean;
};

const LOST =
  'Visor lost touch with the deploy before visor finished, so some workflows may have started. Recent deploys shows what did.';

export const dispatchStore = createStore<DispatchState>()(() => ({ running: false }));

const withEvent = (current: Dispatching | undefined, event: DeployEvent): Dispatching => {
  const now = current ?? { results: [] };

  if (event.type === 'result') return { ...now, results: [...now.results, event] };

  if (event.type === 'done') return { ...now, done: event };

  return { ...now, error: event.message };
};

const failed = (error: string) =>
  dispatchStore.setState(({ dispatching }) => ({
    dispatching: { results: [], ...dispatching, error },
  }));

export const startDispatch = async (
  selection: DeploySelection,
  plan: DeployPlan,
  onSettled: () => void,
) => {
  if (dispatchStore.getState().selection) return;

  dispatchStore.setState({ selection, plan, dispatching: { results: [] }, running: true }, true);

  let finished = false;

  try {
    await dispatchDeploy(selection, (event) => {
      finished ||= event.type !== 'result';
      dispatchStore.setState(({ dispatching }) => ({ dispatching: withEvent(dispatching, event) }));
    });

    // The stream ended without visor's summary, so some workflows may not have reported.
    if (!finished) failed(LOST);
  } catch (error) {
    // Refused before it streamed, nothing started; a stream that broke may have started some.
    if (error instanceof ApiError) failed(errorText(error));
    else if (!finished) failed(LOST);
    else failed(errorText(error));
  } finally {
    dispatchStore.setState({ running: false });
    onSettled();
  }
};

export const clearDispatch = () => {
  if (!dispatchStore.getState().running) dispatchStore.setState({ running: false }, true);
};
