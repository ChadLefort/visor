import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { CameraPage } from './CameraPage';
import { cameraFromPath } from './signalling';

/**
 * Shows the camera `/frame/camera/<entity>` names, on its own, in `root`. With `?embed`, as the
 * native frame hosts it: the page is see-through, so the video sits on the frame's own background.
 */
export const showCamera = (root: HTMLElement) => {
  const entity = cameraFromPath(location.pathname);
  const mode = new URLSearchParams(location.search).get('embed');
  const embed = mode !== null;

  // The frame's stage is 1280 by 800; a camera's page fills whatever window it's in, a card's too.
  document.documentElement.classList.add('camera-page');

  if (embed) {
    document.documentElement.classList.add('camera-embed');
    // A card's view covers it; the doorbell's keeps the whole picture.
    document.documentElement.dataset.fit = mode === 'ring' ? 'contain' : 'cover';
  }

  createRoot(root).render(
    <StrictMode>
      {entity ? (
        <CameraPage entity={entity} embed={embed} />
      ) : (
        <main className="pair">
          <h1>That isn't a camera</h1>
          <p>Open a camera as /frame/camera/camera.name.</p>
        </main>
      )}
    </StrictMode>,
  );
};
