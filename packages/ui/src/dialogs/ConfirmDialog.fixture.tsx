import { createRoot } from 'react-dom/client';

import '../assets/styles/styles.css';
import '../assets/styles/typography.css';
import '../assets/styles/tokens.css';
import '../assets/styles/components.css';

import { ConfirmDialog } from './ConfirmDialog';

const Fixture = () => (
  <main>
    {(['stop', 'primary'] as const).map((tone) => (
      <ConfirmDialog
        key={tone}
        isOpen
        onOpenChange={() => {}}
        title={`Confirm ${tone}`}
        confirmLabel={tone}
        pendingLabel="Working…"
        pending={false}
        tone={tone}
        onConfirm={() => {}}
      >
        <p>Confirm with the {tone} tone.</p>
      </ConfirmDialog>
    ))}
    <span className="button button-danger">danger</span>
    <span className="button button-primary">primary</span>
  </main>
);

const root = document.getElementById('root');

if (root) createRoot(root).render(<Fixture />);
