import { BUILT_IN_THEMES, readablePalette, type Theme } from '@visor/shared/appearance/themes';
import { Button } from '@visor/ui/controls';
import { AUTO_THEME, drawSiteTheme, followSiteTheme, siteTheme } from '@visor/ui/themes/site-theme';
import { Check, ChevronDown, SunMoon } from 'lucide-react';
import { useEffect } from 'react';
import { ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';
import { useStore } from 'zustand';

const Swatch = ({ theme }: { theme: Theme }) => {
  const palette = readablePalette(theme);

  return (
    <span
      className="theme-swatch"
      aria-hidden="true"
      style={{ background: palette.bg, borderColor: palette.border }}
    >
      <i style={{ background: palette.accent }} />
    </span>
  );
};

/**
 * Every theme Visor ships, and Auto, applied to the whole site as you pick it, in the page's nav and
 * the docs' header. It renders only in the browser, where the visitor's stored pick is known, so there's no
 * static guess to disagree with.
 */
export const ThemePicker = () => {
  const selected = useStore(siteTheme, (state) => state.id);

  // Draws the stored theme on load and whenever it changes, here, in another tab or with the system,
  // so a palette a new deploy changed or a pick made elsewhere repaints the page.
  useEffect(() => followSiteTheme(drawSiteTheme), []);

  return (
    <Select
      className="theme-picker field"
      aria-label="Theme"
      selectedKey={selected}
      onSelectionChange={(key) => {
        if (typeof key === 'string') siteTheme.setState({ id: key });
      }}
    >
      <Button className="select-trigger">
        <SelectValue />
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover theme-popover">
        <ListBox>
          <ListBoxItem id={AUTO_THEME} textValue="Auto">
            {({ isSelected }) => (
              <>
                <SunMoon className="theme-auto" size={18} aria-hidden="true" />
                <span>Auto</span>
                {isSelected && <Check size={16} aria-hidden="true" />}
              </>
            )}
          </ListBoxItem>
          {BUILT_IN_THEMES.map((theme) => (
            <ListBoxItem key={theme.id} id={theme.id} textValue={theme.name}>
              {({ isSelected }) => (
                <>
                  <Swatch theme={theme} />
                  <span>{theme.name}</span>
                  {isSelected && <Check size={16} aria-hidden="true" />}
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
};
