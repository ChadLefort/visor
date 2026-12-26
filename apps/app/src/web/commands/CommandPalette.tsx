import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { runShortcut, shortcutFor, useCommands } from '@visor/ui/commands/registry';
import { VIM_SELECTOR } from '@visor/ui/vim/dom';
/* oxlint-disable react-doctor/only-export-components -- The open helper sits beside the palette. */
import { Search } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';

import { useAppKeys } from '~/web/phone-host/phone-host';

import type { PaletteDialog as PaletteDialogComponent } from './PaletteContent';

const TOUCH_OPEN = 'visor:palette-touch';

export const openPaletteForTouch = () => window.dispatchEvent(new Event(TOUCH_OPEN));

const useShortcuts = (
  open: boolean,
  setOpen: (open: boolean) => void,
  setTouched: (touched: boolean) => void,
) => {
  const appKeys = useAppKeys();

  useCommands([
    {
      id: SHELL_COMMANDS.palette.id,
      label: 'Command palette',
      icon: Search,
      keys: 'app.palette',
      run: () => {
        setTouched(false);
        setOpen(!open);
      },
    },
  ]);

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      const keys = shortcutFor(event)?.keys;

      if ((keys && appKeys(keys)) || runShortcut(event)) event.preventDefault();
    };

    const touch = () => {
      setTouched(true);
      setOpen(true);
    };

    const early = (event: KeyboardEvent) => {
      const command = shortcutFor(event);
      const shell = event.target instanceof Element && event.target.closest(VIM_SELECTOR.terminal);

      if (shell || !command?.keys || !command.early || appKeys(command.keys)) return;

      event.preventDefault();
      event.stopPropagation();
      runShortcut(event);
    };

    window.addEventListener('keydown', early, true);
    window.addEventListener('keydown', listener);
    window.addEventListener(TOUCH_OPEN, touch);

    return () => {
      window.removeEventListener('keydown', early, true);
      window.removeEventListener('keydown', listener);
      window.removeEventListener(TOUCH_OPEN, touch);
    };
  }, [appKeys, setOpen, setTouched]);
};

let paletteImport: Promise<{ default: typeof PaletteDialogComponent }> | undefined;

const loadPalette = () =>
  (paletteImport ??= import('./PaletteContent').then(
    (module) => ({ default: module.PaletteDialog }),
    (error: unknown) => {
      paletteImport = undefined;

      throw error;
    },
  ));

const PaletteDialog = lazy(loadPalette);

export const CommandPalette = () => {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  // Opened by touch, it gets no autofocus: React Aria would hold it back waiting for a keyboard
  // that iOS won't open outside a tap, so it drops in at once and a tap on the field types. A
  // shortcut from a keyboard, an iPad's included, still focuses the search.
  const [touched, setTouched] = useState(false);

  if (open && !opened) setOpened(true);

  useShortcuts(open, setOpen, setTouched);

  useEffect(() => {
    const warm = () => {
      void loadPalette();
    };

    window.addEventListener('pointerdown', warm, { once: true, passive: true });
    window.addEventListener('keydown', warm, { once: true });

    return () => {
      window.removeEventListener('pointerdown', warm);
      window.removeEventListener('keydown', warm);
    };
  }, []);

  if (!opened) return null;

  return (
    <Suspense fallback={null}>
      <PaletteDialog open={open} onOpenChange={setOpen} autoFocus={!touched} />
    </Suspense>
  );
};
