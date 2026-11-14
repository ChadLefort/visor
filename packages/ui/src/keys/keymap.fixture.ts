import { parseChord } from '@visor/shared/keybindings';

import { chordMatches, pressedChord } from './keymap';

// Each keydown is read the way Keyboard Settings records it and a handler matches it, from the
// browser's own KeyboardEvent rather than a plain object.
window.addEventListener('keydown', (event) => {
  const output = document.createElement('output');
  const at = parseChord('@');

  try {
    output.textContent = JSON.stringify({
      chord: pressedChord(event, false) ?? null,
      matches: at ? chordMatches(at, event, false) : null,
    });
  } catch (error) {
    output.textContent = JSON.stringify({ error: String(error) });
  }

  document.body.append(output);
});

document.body.dataset.ready = 'true';
