import { useState } from 'react';
import { Button } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { ToolCallRow } from './ToolActivity';

const message = {
  id: 'call',
  role: 'tool',
  text: '',
  toolCallId: 'call',
  toolName: 'bash',
  toolArguments: JSON.stringify({ command: 'bun run e2e' }),
  toolPhase: 'call',
} as const;

const OutputBoxFixture = () => {
  const [lines, setLines] = useState(60);
  const [running, setRunning] = useState(true);

  const output = Array.from({ length: lines }, (_, line) => `line ${line + 1}`).join('\n');

  return (
    <main>
      <Button onPress={() => setLines((count) => count + 20)}>More output</Button>
      <Button onPress={() => setRunning(false)}>Finish</Button>
      <ToolCallRow
        message={running ? message : { ...message, text: output, toolPhase: 'result' }}
        liveTool={
          running
            ? { id: 'call', name: 'bash', arguments: message.toolArguments, output }
            : undefined
        }
      />
    </main>
  );
};

const root = document.getElementById('root');

if (root) createRoot(root).render(<OutputBoxFixture />);
