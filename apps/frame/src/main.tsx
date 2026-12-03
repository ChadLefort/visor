import { FRAME_PAGE_PATH, FRAME_SCALES } from '@visor/shared/frame/frame';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { pageIsUp } from './data/api';
import { keepState } from './data/kept';
import { pairFromLocation } from './data/pairing';
import { store } from './data/store';
import { browserDeps, startStream } from './data/stream';
import { fitStage, fullScreenOnTap, markKiosk } from './stage';
import { applyRoot } from './theme/apply';
import { scheduleDailyReload } from './time/schedule';

import 'virtual:frame-tokens.css';
import './styles/base.css';

const root = document.getElementById('root');

if (!root) throw new Error('The frame page has no #root.');

// Visor's theme and the owner's scale, live: one write of custom properties on :root, outside
// React, so nothing re-renders for them.
const applyLook = () =>
  applyRoot(
    store.get('theme'),
    FRAME_SCALES[store.get('layout')?.scale ?? 'standard'],
    document.documentElement,
  );

const connect = async () => {
  if (location.hash.includes('pair=')) store.set('pairing', 'pending');

  const pairing = await pairFromLocation({ location, history });

  if (pairing === 'paired') markKiosk();

  store.set('pairing', pairing === 'failed' ? 'failed' : undefined);

  if (pairing !== 'failed') startStream(store, browserDeps());
};

const startFrame = (element: HTMLElement) => {
  createRoot(element).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

  fitStage(element);
  fullScreenOnTap();
  scheduleDailyReload(pageIsUp, () => location.reload());
  keepState(store);
  store.subscribe('theme', applyLook);
  store.subscribe('layout', applyLook);
  void connect();
};

// A camera's live view is a page of its own, with its code split from the frame's.
if (location.pathname.startsWith(`${FRAME_PAGE_PATH}camera/`)) {
  void import('./camera/show').then(({ showCamera }) => showCamera(root));
} else startFrame(root);
