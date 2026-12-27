import { store } from './store';

let visits = 0;

export const visit = () => visits;

export const leaveDashboard = () => {
  visits++;
  store.set('confirm', undefined);
};
