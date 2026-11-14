import { useEffect } from 'react';

import { guardTouchTaps, trackScrollActivity } from './scroll-activity';

export const useScrollActivity = () => {
  useEffect(() => trackScrollActivity(document), []);
  useEffect(() => guardTouchTaps(document), []);
};
