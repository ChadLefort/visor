import { BUILT_IN_THEMES, readablePalette } from '@visor/shared/appearance/themes';
import { SHIKI_THEMES } from '@visor/ui/themes/shiki-themes';

export const codeThemes = () =>
  Promise.all(
    BUILT_IN_THEMES.map(async (theme) => {
      const { default: syntax } = await SHIKI_THEMES[theme.syntax]();

      return {
        ...syntax,
        name: theme.id,
        type: theme.scheme,
        // Expressive Code checks the tokens' contrast against this; the page draws the same panel.
        colors: { ...syntax.colors, 'editor.background': readablePalette(theme).panel },
      };
    }),
  );

export const codeThemeSelector = ({ name }: { name: string }) => `[data-site-theme='${name}']`;

export const CODE_FRAME_STYLES = {
  borderColor: 'var(--border)',
  borderRadius: 'var(--radius-md)',
  codeBackground: 'var(--panel-solid)',
  scrollbarThumbColor: 'color-mix(in srgb, var(--dim) 40%, transparent)',
  scrollbarThumbHoverColor: 'color-mix(in srgb, var(--dim) 65%, transparent)',
  frames: {
    shadowColor: 'transparent',
    frameBoxShadowCssValue: 'none',
    editorBackground: 'var(--panel-solid)',
    editorTabBarBackground: 'var(--sidebar-solid)',
    editorTabBarBorderColor: 'var(--border)',
    editorTabBarBorderBottomColor: 'var(--border)',
    editorActiveTabBackground: 'var(--panel-solid)',
    editorActiveTabForeground: 'var(--text)',
    editorActiveTabIndicatorTopColor: 'var(--accent)',
    terminalBackground: 'var(--panel-solid)',
    terminalTitlebarBackground: 'var(--sidebar-solid)',
    terminalTitlebarForeground: 'var(--muted)',
    terminalTitlebarBorderBottomColor: 'var(--border)',
    terminalTitlebarDotsForeground: 'var(--border)',
    terminalTitlebarDotsOpacity: '1',
    inlineButtonForeground: 'var(--muted)',
    inlineButtonBorder: 'var(--border)',
    tooltipSuccessBackground: 'var(--accent)',
    tooltipSuccessForeground: 'var(--on-accent)',
  },
};
