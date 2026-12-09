import { QUIET_START } from './launch-protocol';

export const markSwitched = () => {
  document.documentElement.dataset[QUIET_START] = '';
};
