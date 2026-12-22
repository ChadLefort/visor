import { FRAME_PAGE_PATH } from '@visor/frame-shared/wire/frame';
import { useEffect, useState } from 'react';

import { Icon } from '../ui/Icon';
import { openCamera } from './connect';
import { LiveVideo } from './LiveVideo';
import { cameraError, INITIAL_CAMERA } from './signalling';
import type { CameraState, CameraStats } from './signalling';
import { usePageVisible } from './visible';

import './camera.css';

const PHASES: Record<CameraState['phase'], string> = {
  starting: 'Starting',
  answering: 'Waiting for the camera',
  connecting: 'Connecting',
  playing: 'Live',
  failed: 'Failed',
  closed: 'Closed',
};

const size = ({ width, height }: CameraStats) =>
  width !== undefined && height !== undefined ? `${width} x ${height}` : 'No video yet';

const Status = ({ state, stats }: { state: CameraState; stats: CameraStats }) => (
  <div className="camera-status" role="status">
    <p>
      {PHASES[state.phase]}, connection {state.connection}
    </p>
    <p>
      {size(stats)}, {stats.framesDecoded ?? 0} frames decoded
      {stats.fps === undefined ? '' : `, ${stats.fps} fps`}
    </p>
    <p>
      {stats.codec ?? 'Codec unknown'}, decoder {stats.decoder ?? 'not reported'}
    </p>
    {state.error ? <p className="camera-error">{state.error}</p> : null}
  </div>
);

const useCameraStream = (entity: string, embed: boolean) => {
  const [state, setState] = useState(INITIAL_CAMERA);
  const [stats, setStats] = useState<CameraStats>({});
  const [stream, setStream] = useState<MediaStream>();
  const [attempt, setAttempt] = useState(0);
  const visible = usePageVisible();

  useEffect(() => {
    if (!visible) return undefined;

    const close = openCamera(entity, {
      onState: setState,
      onStream: setStream,
      ...(embed ? {} : { onStats: setStats }),
    });

    window.addEventListener('pagehide', close);

    return () => {
      window.removeEventListener('pagehide', close);
      close();
      setStream(undefined);
    };
  }, [entity, visible, embed, attempt]);

  return { state, stats, stream, retry: () => setAttempt((count) => count + 1) };
};

export const CameraPage = ({ entity, embed }: { entity: string; embed: boolean }) => {
  const { state, stats, stream, retry } = useCameraStream(entity, embed);

  if (embed) {
    return (
      <main className="camera is-embed">
        <LiveVideo
          stream={stream}
          label="Live camera"
          className="camera-video"
          error={cameraError(state)}
          onRetry={retry}
        />
      </main>
    );
  }

  return (
    <main className="camera">
      <LiveVideo
        stream={stream}
        label="Live camera"
        className="camera-video"
        error={cameraError(state)}
        onRetry={retry}
      />
      <Status state={state} stats={stats} />
      <button
        type="button"
        className="camera-close"
        aria-label="Close"
        onClick={() => location.assign(FRAME_PAGE_PATH)}
      >
        <Icon name="close" size={32} />
      </button>
    </main>
  );
};
