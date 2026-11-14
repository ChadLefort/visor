import { createRoot } from 'react-dom/client';

import '../assets/styles/styles.css';
import '../assets/styles/typography.css';
import '../assets/styles/tokens.css';
import '../assets/styles/components.css';

import { ProviderIcon } from '../BrandIcons';
import { StatusIcon } from '../ui';

const ROWS = [
  { key: 'chat-1', provider: 'anthropic', summary: 'Claude, working' },
  { key: 'chat-2', provider: 'anthropic', summary: 'Another Claude chat' },
  { key: 'PROJ-5311', provider: 'claude-code', summary: 'A ticket on Claude Code' },
  { key: 'chat-3', provider: 'openai-codex', summary: 'A Codex chat' },
  { key: 'chat-4', provider: 'github-copilot', summary: 'A Copilot chat' },
  { key: 'chat-5', provider: 'google', summary: 'Gemini keeps the spinner' },
];

/** A Working row for each provider, the first five with a pet and Gemini with the spinner. */
export const WorkingRows = () => (
  <main style={{ padding: 24, width: 320 }}>
    {ROWS.map((row) => (
      <div key={row.key} className="ticket-item-top" data-row={row.key}>
        <span>{row.summary}</span>
        <span className="ticket-item-marks">
          <ProviderIcon provider={row.provider} size={14} />
          <StatusIcon status="running" label="Working" pet={row} />
        </span>
      </div>
    ))}
  </main>
);

const root = document.getElementById('root');

if (root) createRoot(root).render(<WorkingRows />);
