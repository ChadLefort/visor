import { TERMINAL_KEYS, terminalVariable } from '@visor/shared/appearance/themes';
import { runShortcut } from '@visor/ui/commands/registry';
import { VIM_ATTRIBUTE } from '@visor/ui/vim/dom';
import { FitAddon, Ghostty, Terminal } from 'ghostty-web';
import type { ITerminalOptions } from 'ghostty-web';
import wasm from 'ghostty-web/ghostty-vt.wasm?url';

import { openWebLink } from './terminal-links';

// An installed Nerd Font draws prompt icons and powerline glyphs; the bundled font covers the rest.
const FONT_FAMILY =
  '"JetBrainsMono Nerd Font", "JetBrainsMono NF", "Symbols Nerd Font Mono", "JetBrains Mono", "Nerd Glyphs", ui-monospace, monospace';

const terminalTheme = () => {
  const style = getComputedStyle(document.documentElement);

  return Object.fromEntries(
    TERMINAL_KEYS.map((key) => [key, style.getPropertyValue(terminalVariable(key)).trim()]),
  );
};

export const loadGhostty = async () => {
  // The bundled copy is a data: URL, which the CSP refuses; this one is served same-origin.
  const ghostty = await Ghostty.load(wasm);

  // A canvas never fetches a font itself, and the glyphs only load for a character in their range.
  await Promise.all([
    document.fonts.load('14px "JetBrains Mono"'),
    document.fonts.load('14px "Nerd Glyphs"', '\ue0b0'),
  ]);

  return ghostty;
};

type TerminalOptions = Pick<ITerminalOptions, 'autoFocus' | 'snapshot'>;

export const openTerminal = (
  ghostty: Ghostty,
  element: HTMLElement,
  { autoFocus, snapshot }: TerminalOptions,
) => {
  const terminal = new Terminal({
    ghostty,
    autoFocus,
    snapshot,
    fontSize: 14,
    fontFamily: FONT_FAMILY,
    theme: terminalTheme(),
    cursorBlink: true,
    scrollback: 10_000,
    onLinkActivate: openWebLink,
  });

  const fit = new FitAddon();

  terminal.loadAddon(fit);
  terminal.open(element);
  terminal.textarea?.setAttribute(VIM_ATTRIBUTE.paneFocus, '');

  // App shortcuts still work with the shell focused, without taking its Ctrl keys.
  terminal.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown' || !runShortcut(event, true)) return true;

    event.preventDefault();

    return false;
  });

  return { terminal, fit };
};
