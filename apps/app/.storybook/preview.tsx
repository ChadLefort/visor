import type { Preview } from '@storybook/react-vite';
import { BUILT_IN_THEMES, DEFAULT_THEME_ID, resolveTheme } from '@visor/shared/appearance/themes';
import { useTabFocus } from '@visor/ui/controls/tab-focus';
import { themeCss } from '@visor/ui/themes/css';
import { setSyntaxTheme } from '@visor/ui/themes/syntax';
import { useLayoutEffect } from 'react';

import '../src/web/assets/styles/react-aria.css';
// The app's own stylesheet, which brings @visor/ui's: stories from src/web/shared use its classes.
import '../src/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '../src/web/settings/assets/checkbox.css';
import '../src/web/settings/assets/settings.css';
import '../src/web/shell/assets/sidebar.css';
import './preview.css';

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Visor theme',
      toolbar: {
        icon: 'paintbrush',
        items: BUILT_IN_THEMES.map(({ id, name }) => ({ value: id, title: name })),
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'one-dark' },
  parameters: { a11y: { test: 'error' }, layout: 'padded' },
  decorators: [
    (Story, context) => {
      const theme = resolveTheme({
        theme: typeof context.globals.theme === 'string' ? context.globals.theme : DEFAULT_THEME_ID,
        custom: [],
      });

      useTabFocus();
      useLayoutEffect(() => {
        setSyntaxTheme({ theme: theme.syntax, themeType: theme.scheme });
      }, [theme]);

      return (
        <main className="story-canvas">
          <style>{themeCss(theme)}</style>
          <Story />
        </main>
      );
    },
  ],
};

export default preview;
