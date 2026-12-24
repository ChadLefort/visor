import { registerCustomTheme } from '@pierre/diffs';
import { SYNTAX_THEMES } from '@visor/shared/appearance/themes';

for (const [id] of SYNTAX_THEMES) {
  registerCustomTheme(id, async () => (await import('./highlights')).loadHighlightTheme(id), 'zed');
}
