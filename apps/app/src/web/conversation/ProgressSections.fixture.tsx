import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import './assets/progress.css';

import { ProgressSection } from './ProgressSection';

// The folded headings a conversation shows under its messages, as a phone sees them.
const Fixture = () => (
  <main style={{ padding: 16 }}>
    <div className="conversation-progress">
      {['review', 'todos', 'agents'].map((id) => (
        <ProgressSection key={id} id={id} label={id} title={<>{id} · 2</>}>
          <p>{id} details</p>
        </ProgressSection>
      ))}
    </div>
  </main>
);

const root = document.getElementById('root');

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <Fixture />
    </PreferencesProvider>,
  );
