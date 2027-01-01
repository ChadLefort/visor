import { createRoot } from 'react-dom/client';

import '../assets/styles/styles.css';
import '../assets/styles/typography.css';
import '../assets/styles/tokens.css';
import '../assets/styles/components.css';

import { StatusIcon } from '../feedback/ui';
import { ProviderIcon } from '../marks/BrandIcons';

const ROWS = [
  { key: 'chat-1', provider: 'anthropic', summary: 'Claude, working' },
  { key: 'chat-2', provider: 'anthropic', summary: 'Another Claude chat' },
  { key: 'PROJ-5311', provider: 'claude-code', summary: 'A ticket on Claude Code' },
  { key: 'chat-3', provider: 'openai-codex', summary: 'A Codex chat' },
  { key: 'chat-4', provider: 'github-copilot', summary: 'A Copilot chat' },
  { key: 'chat-5', provider: 'google', summary: 'Gemini keeps the spinner' },
];

export const WorkingRows = () => (
  <main style={{ padding: 24, width: 320 }}>
    {ROWS.map((row) => (
      <div
        key={row.key}
        data-row={row.key}
        style={{ display: 'flex', alignItems: 'center', gap: 8 }}
      >
        <span style={{ flex: 1 }}>{row.summary}</span>
        <ProviderIcon provider={row.provider} size={14} />
        <StatusIcon status="running" label="Working" pet={row} />
      </div>
    ))}
  </main>
);

const root = document.getElementById('root');

if (root) createRoot(root).render(<WorkingRows />);
