import { store } from './store';

let visits = 0;

export const visit = () => visits;

/**
 * The dashboard went back to the photos: a question it left open goes, and an answer still on its
 * way to a call made there opens nothing. The owner asks again from the tile. Apart from the calls
 * in `actions.ts`, which load with the dashboard, since the idle page calls this.
 */
export const leaveDashboard = () => {
  visits++;
  store.set('confirm', undefined);
};
