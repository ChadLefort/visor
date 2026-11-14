import { type FrameStore, store as frameStore } from './store';

// Counts the times the dashboard went back to photos, so an answer to a call made before can tell.
let visits = 0;

/** How many times the dashboard has gone back to the photos. */
export const visit = () => visits;

/**
 * The dashboard went back to the photos: a question it left open goes, and an answer still on its
 * way to a call made there opens nothing. The owner asks again from the tile. Apart from the calls
 * in `actions.ts`, which load with the dashboard, since the idle page calls this.
 */
export const leaveDashboard = (store: FrameStore = frameStore) => {
  visits++;
  store.set('confirm', undefined);
};
