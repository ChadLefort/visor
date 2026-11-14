import { useEffect, useState } from 'react';

import { useLayout } from '../data/layout';
import { useFrame } from '../data/store';
import { useCameraViews } from './lazy';
import { cameraLabel, RING_MS } from './ring';

/**
 * The doorbell takeover: when a camera card's doorbell rings, its live view fills the frame over
 * whatever shows, night included, for a minute or until a tap. A voice satellite in use comes
 * first; the doorbell shows again if it's still ringing when the satellite is done.
 */
export const RingGate = () => {
  const ring = useFrame('ring');
  const voice = useFrame('voice');
  const layout = useLayout();
  const cameras = useFrame('cameras');
  const [dismissed, setDismissed] = useState<number>();
  const [expired, setExpired] = useState<number>();

  useEffect(() => {
    if (!ring) return undefined;

    const timer = setTimeout(() => setExpired(ring.heard), ring.heard + RING_MS - Date.now());

    return () => clearTimeout(timer);
  }, [ring]);

  // Each ring is known by when this frame heard it, so a new one shows after one was tapped away.
  const showing = ring !== undefined && dismissed !== ring.heard && expired !== ring.heard;
  const listening = voice !== undefined && voice.phase !== 'idle';
  const views = useCameraViews(showing);

  if (!ring || !showing || listening || !views) return null;

  const { title, icon } = cameraLabel(ring.camera, layout, cameras);

  return (
    <views.Takeover
      camera={ring.camera}
      title={title}
      icon={icon}
      onClose={() => setDismissed(ring.heard)}
    />
  );
};
