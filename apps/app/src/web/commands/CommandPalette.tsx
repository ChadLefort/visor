import { SHELL_COMMANDS } from '@visor/shared/web-shell';
import { runShortcut, useCommands } from '@visor/ui/commands/registry';
import { Modal } from '@visor/ui/controls';
/* oxlint-disable react-doctor/only-export-components -- The open helper sits beside the palette. */
import { Search } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Dialog, ModalOverlay } from 'react-aria-components';
import './assets/command-palette.css';

const TOUCH_OPEN = 'visor:palette-touch';

/** Opens the palette from a touch, like the phone's pull-down or its top bar button. */
export const openCommandPalette = () => window.dispatchEvent(new Event(TOUCH_OPEN));

// One listener runs every registered shortcut, including the palette's own.
const useShortcuts = (
  open: boolean,
  setOpen: (open: boolean) => void,
  setTouched: (touched: boolean) => void,
) => {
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
      if (!event.defaultPrevented && runShortcut(event)) event.preventDefault();
    };

    const touch = () => {
      setTouched(true);
      setOpen(true);
    };

    window.addEventListener('keydown', listener);
    window.addEventListener(TOUCH_OPEN, touch);

    return () => {
      window.removeEventListener('keydown', listener);
      window.removeEventListener(TOUCH_OPEN, touch);
    };
  }, [setOpen, setTouched]);
};

// The list, its search and its Vim keys load when the palette first opens, which keeps them out of
// the first page load.
const PaletteContent = lazy(() =>
  import('./PaletteContent').then((module) => ({ default: module.PaletteContent })),
);

export const CommandPalette = () => {
  const [open, setOpen] = useState(false);
  // Opened by touch, it gets no autofocus: React Aria would hold it back waiting for a keyboard
  // that iOS won't open outside a tap, so it drops in at once and a tap on the field types. A
  // shortcut from a keyboard, an iPad's included, still focuses the search.
  const [touched, setTouched] = useState(false);

  useShortcuts(open, setOpen, setTouched);

  return (
    <ModalOverlay
      className="command-palette-overlay"
      isOpen={open}
      onOpenChange={setOpen}
      isDismissable
      data-command-palette-overlay
    >
      <Modal className="command-palette">
        <Dialog className="command-palette-dialog" aria-label="Command palette">
          <Suspense>
            <PaletteContent close={() => setOpen(false)} autoFocus={!touched} />
          </Suspense>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
