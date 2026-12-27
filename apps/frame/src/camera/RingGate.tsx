import { FRAME_GATES } from '@visor/frame-shared/wire/frame';
import { useEffect, useState } from 'react';

import { useLayout } from '../data/layout';
import { useFrame } from '../data/store';
import { useCameraViews } from './lazy';
import { cameraLabel } from './ring';

export const RingGate = () => {
  const ring = useFrame('ring');
  const voice = useFrame('voice');
  const layout = useLayout();
  const cameras = useFrame('cameras');
  const [dismissed, setDismissed] = useState<number>();
  const [expired, setExpired] = useState<number>();

  useEffect(() => {
    if (!ring) return undefined;

    const timer = setTimeout(
      () => setExpired(ring.heard),
      ring.heard + FRAME_GATES.ringMs - Date.now(),
    );

    return () => clearTimeout(timer);
  }, [ring]);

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
