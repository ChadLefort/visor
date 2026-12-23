import { usePaneFocused } from '@visor/cli-shared/app/focus';
import { usePopupOpen } from '@visor/cli-shared/popup/page-popups';

import { usePagePane } from './page-pane';

export const useActive = () => {
  const { focused } = usePagePane();
  const railAway = usePaneFocused();
  const popup = usePopupOpen();

  return focused && railAway && !popup;
};
