import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { PageTabs } from './PageTabs';

const TABS = ['Your PRs', 'Review requests', 'All PRs', 'Actions', 'Deploy'];

// Tabs too wide for a phone, opening on the last one, as GitHub opens on Deploy.
const Fixture = () => {
  const [current, setCurrent] = useState('Deploy');

  return (
    <main style={{ padding: 16 }}>
      <PageTabs label="Fixture lists" current={current}>
        {TABS.map((tab) => (
          <a
            key={tab}
            className="segment"
            href={`#${tab}`}
            aria-current={tab === current ? 'page' : undefined}
            onClick={(event) => {
              event.preventDefault();
              setCurrent(tab);
            }}
          >
            {tab}
          </a>
        ))}
      </PageTabs>
    </main>
  );
};

const element = document.getElementById('root');

if (element) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);
  createRoot(element).render(<Fixture />);
}
