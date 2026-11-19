import { VIM_ATTRIBUTE } from '@visor/ui/vim/dom';

import { completeEdit } from './ex-paths';

export type VimPrompt = 'search' | 'command';

// The prompt's first character says what it is, and each gets its icon and hint, as Noice's do.
const PROMPTS: Record<string, { kind: VimPrompt; hint: string; icons: string[] }> = {
  '/': {
    kind: 'search',
    hint: 'Search this file…',
    icons: ['m21 21-4.34-4.34 M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0', 'm7 6 5 5 5-5 M7 13l5 5 5-5'],
  },
  '?': {
    kind: 'search',
    hint: 'Search back through this file…',
    icons: [
      'm21 21-4.34-4.34 M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
      'm17 11-5-5-5 5 M17 18l-5-5-5 5',
    ],
  },
  ':': { kind: 'command', hint: 'Run a Vim command…', icons: ['m9 18 6-6-6-6'] },
};

const SVG = 'http://www.w3.org/2000/svg';

const icon = (path: string) => {
  const svg = document.createElementNS(SVG, 'svg');
  const shape = document.createElementNS(SVG, 'path');

  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  shape.setAttribute('d', path);
  svg.append(shape);

  return svg;
};

// Typing `:ask`, with or without a range, shows where it's going before it goes.
const ASK = /^[^a-z]*ask(?:\s|$)/i;

const askTargetLabel = (input: HTMLInputElement, askTarget: () => string | undefined) => {
  const label = document.createElement('span');

  label.className = 'file-editor-prompt-target';
  input.addEventListener('input', () => {
    if (!ASK.test(input.value)) {
      label.textContent = '';

      return;
    }

    const target = askTarget();

    label.textContent = target ? `to ${target}` : 'No conversation yet, so this opens a comment';
  });

  return label;
};

// Tab finishes a path after `:e`, and otherwise moves on as it does anywhere.
const completeOnTab = (input: HTMLInputElement, listedFiles: () => readonly string[]) =>
  input.addEventListener('keydown', (event) => {
    const next = event.key === 'Tab' ? completeEdit(input.value, listedFiles()) : undefined;

    if (next === undefined) return;

    event.preventDefault();
    input.value = next;
  });

/** Turns Vim's bare prompt line into the palette's search row. Returns which prompt it is. */
export const decoratePrompt = (
  dialog: HTMLElement,
  askTarget: () => string | undefined,
  listedFiles: () => readonly string[],
): VimPrompt | undefined => {
  const input = dialog.querySelector('input');
  const line = input?.parentElement;
  const prefix = line?.firstChild;
  const prompt = PROMPTS[prefix?.textContent ?? ''];

  if (!input || !line || !prefix || !prompt) return undefined;

  const icons = document.createElement('span');
  const close = document.createElement('kbd');

  icons.className = 'file-editor-prompt-icons';
  icons.append(...prompt.icons.map(icon));
  close.textContent = 'Esc';
  input.placeholder = prompt.hint;
  input.setAttribute('aria-label', prompt.hint);
  prefix.remove();
  // Vim's note about which regular expressions it takes, which Noice's box doesn't have either.
  line.nextElementSibling?.remove();
  line.prepend(icons);
  line.append(askTargetLabel(input, askTarget), close);
  dialog.setAttribute(VIM_ATTRIBUTE.prompt, prompt.kind);
  dialog.setAttribute('data-popup', '');

  if (prompt.kind === 'command') completeOnTab(input, listedFiles);

  return prompt.kind;
};
