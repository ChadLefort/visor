import { useEffect, useState } from 'react';

import { followSiteTheme } from './site-theme';

export const useSiteTheme = () => {
  const [theme, setTheme] = useState('one-dark');

  useEffect(() => followSiteTheme(({ id }) => setTheme(id)), []);

  return theme;
};
