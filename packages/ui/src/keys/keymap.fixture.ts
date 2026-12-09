import { parseSequence } from '@visor/shared/navigation/keybindings';

import { chordMatches, pressedChord } from './keymap';

window.addEventListener('keydown', (event) => {
  const output = document.createElement('output');
  const [at] = parseSequence('@') ?? [];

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
