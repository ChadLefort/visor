import type {
  DeployDone,
  DeployEvent,
  DeployPlan,
  DeployResult,
  DeploySelection,
} from '@visor/shared/deploy';
import { ApiError, errorText } from '@visor/ui/api';
import { createStore, useStore } from 'zustand';

import { dispatchDeploy } from './queries';

export type Dispatching = { results: DeployResult[]; done?: DeployDone; error?: string };

/**
 * The deploy that went out from this page, kept outside the Deploy tab, so leaving it mid-deploy
 * loses nothing and coming back shows the same deploy, locked, until the owner plans another.
 */
type DispatchState = {
  /** What was sent; set from the moment it goes until the owner plans another. */
  selection?: DeploySelection;
  /** The plan it went out with, so its results show without planning it again. */
  plan?: DeployPlan;
  dispatching?: Dispatching;
  running: boolean;
};

export const LOST =
  'Visor lost touch with the deploy before visor finished, so some workflows may have started. Recent deploys shows what did.';

const store = createStore<DispatchState>()(() => ({ running: false }));

export const dispatchState = () => store.getState();

export const useDispatchState = () => useStore(store);

const withEvent = (current: Dispatching | undefined, event: DeployEvent): Dispatching => {
  const now = current ?? { results: [] };

  if (event.type === 'result') return { ...now, results: [...now.results, event] };

  if (event.type === 'done') return { ...now, done: event };

  return { ...now, error: event.message };
};

const failed = (error: string) =>
  store.setState(({ dispatching }) => ({ dispatching: { results: [], ...dispatching, error } }));

/**
 * Sends the deploy once: a second call does nothing until the owner plans another, however
 * quickly it comes. `onSettled` runs when it ends, whether or not the tab is still open.
 */
export const startDispatch = async (
  selection: DeploySelection,
  plan: DeployPlan,
  onSettled: () => void,
) => {
  if (dispatchState().selection) return;

  store.setState({ selection, plan, dispatching: { results: [] }, running: true }, true);

  let finished = false;

  try {
    await dispatchDeploy(selection, (event) => {
      finished ||= event.type !== 'result';
      store.setState(({ dispatching }) => ({ dispatching: withEvent(dispatching, event) }));
    });

    // The stream ended without visor's summary, so some workflows may not have reported.
    if (!finished) failed(LOST);
  } catch (error) {
    // Refused before it streamed, nothing started; a stream that broke may have started some.
    if (error instanceof ApiError) failed(errorText(error));
    else if (!finished) failed(LOST);
    else failed(errorText(error));
  } finally {
    store.setState({ running: false });
    onSettled();
  }
};

export const clearDispatch = () => {
  if (!dispatchState().running) store.setState({ running: false }, true);
};
