import type { CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { useVimNavigation } from './useVimNavigation';

setVimMode(true);

const at = (left: number, top: number, width: number, height: number): CSSProperties => ({
  position: 'absolute',
  left,
  top,
  width,
  height,
  margin: 0,
  padding: 0,
});

const fill: CSSProperties = { display: 'block', width: '100%', height: 40 };

// The workspace with a page narrower than the top bar: the top bar holds its overview, so moves from
// it start at the focused control, and main-content holds the page's header and list. With
// `?details`, a details pane sits in main-content below the top bar's far end, far down.
const App = () => {
  useVimNavigation();

  return (
    <>
      <aside style={at(0, 0, 200, 760)}>
        <nav aria-label="Views" style={at(0, 60, 200, 640)}>
          <a href="#board">Board</a>
        </nav>
      </aside>
      <header style={at(200, 0, 800, 50)}>
        <section aria-label="Overview" style={at(10, 10, 290, 30)}>
          <button type="button">Overview</button>
        </section>
        <button type="button" style={at(750, 10, 40, 30)}>
          Notifications
        </button>
      </header>
      <main id="main-content" tabIndex={-1} style={at(200, 50, 800, 710)}>
        <section aria-label="Todos" style={at(200, 10, 400, 640)}>
          <header style={at(0, 0, 400, 40)}>
            <button type="button" style={fill}>
              Capture
            </button>
          </header>
          <div data-vim-pane style={at(0, 60, 400, 580)}>
            <button type="button" style={fill}>
              Row
            </button>
          </div>
        </section>
        {location.search.includes('details') && (
          <aside aria-label="Details" style={at(700, 350, 100, 300)}>
            <button type="button" style={fill}>
              Detail
            </button>
          </aside>
        )}
      </main>
    </>
  );
};

const element = document.getElementById('root');

if (element) {
  createRoot(element).render(
    <PreferencesProvider>
      <App />
    </PreferencesProvider>,
  );
}
