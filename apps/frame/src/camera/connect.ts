import { framePath } from '@visor/shared/frame/frame';
import {
  FrameCameraConfigSchema,
  FrameCameraStartedSchema,
} from '@visor/shared/frame/frame-camera';
import type { FrameCameraCandidate, FrameCameraConfig } from '@visor/shared/frame/frame-camera';

import { post, request, send, sendJson } from '../data/api';
import {
  INITIAL_CAMERA,
  keepVideoFeedback,
  parseCameraEvent,
  readStats,
  remoteCandidate,
  signal,
} from './signalling';
import type { CameraAction, CameraState, CameraStats } from './signalling';

const STATS_MS = 1000;
const EVENTS = ['answer', 'candidate', 'error', 'closed'] as const;

export type CameraView = {
  onState: (state: CameraState) => void;
  onStream: (stream: MediaStream) => void;
  onStats?: (stats: CameraStats) => void;
};

type Dispatch = (action: CameraAction) => void;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const createPeer = (config: FrameCameraConfig, view: CameraView, dispatch: Dispatch) => {
  const peer = new RTCPeerConnection({ iceServers: config.iceServers });
  const remote = new MediaStream();

  if (config.dataChannel) peer.createDataChannel(config.dataChannel);

  // Audio first, then video, as Home Assistant's player offers them; Nest expects both.
  peer.addTransceiver('audio', { direction: 'recvonly' });
  peer.addTransceiver('video', { direction: 'recvonly' });
  peer.ontrack = (event) => {
    const first = remote.getTracks().length === 0;

    remote.addTrack(event.track);

    if (first) view.onStream(remote);
  };
  peer.onicecandidate = ({ candidate }) => {
    if (candidate) {
      dispatch({
        type: 'local-candidate',
        candidate: {
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid,
          sdpMLineIndex: candidate.sdpMLineIndex,
          usernameFragment: candidate.usernameFragment,
        },
      });
    }
  };
  peer.onconnectionstatechange = () =>
    dispatch({ type: 'connection', state: peer.connectionState });

  return peer;
};

const followSession = (
  session: string,
  peer: RTCPeerConnection,
  dispatch: Dispatch,
  closed: () => boolean,
  onEnd: () => void,
) => {
  const source = new EventSource(framePath('cameraEvents', { session }));
  const fail = (error: unknown) => dispatch({ type: 'failed', message: message(error) });

  for (const name of EVENTS) {
    source.addEventListener(name, (received) => {
      const event = parseCameraEvent(name, String(received.data));

      if (!event) return;

      if (event.event === 'answer') {
        peer
          .setRemoteDescription({
            type: 'answer',
            sdp: keepVideoFeedback(peer.localDescription?.sdp ?? '', event.data.answer),
          })
          .then(() => dispatch({ type: 'answered' }), fail);
      } else if (event.event === 'candidate') {
        peer.addIceCandidate(remoteCandidate(event.data)).catch(() => {});
      } else if (event.event === 'error') fail(new Error(event.data.message));
      else {
        dispatch({ type: 'closed', reason: event.data.reason });
        source.close();
        onEnd();
      }
    });
  }

  // Visor ends the session when this stream drops, so it isn't reopened.
  source.onerror = () => {
    source.close();
    onEnd();

    if (!closed()) fail(new Error('The camera’s stream from Visor dropped.'));
  };

  return source;
};

export const openCamera = (entity: string, view: CameraView) => {
  let state = INITIAL_CAMERA;
  let peer: RTCPeerConnection | undefined;
  let events: EventSource | undefined;
  let stats: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const stopMedia = () => {
    clearInterval(stats);
    stats = undefined;
    peer?.close();
  };

  const sendCandidate = (candidate: FrameCameraCandidate) => {
    sendJson(framePath('cameraCandidates', { session: state.session ?? '' }), candidate).catch(
      () => {
        // One lost candidate rarely matters; a connection that fails says so itself.
      },
    );
  };

  const dispatch: Dispatch = (action) => {
    const next = signal(state, action);

    state = next.state;
    next.send.forEach(sendCandidate);
    view.onState(state);
  };

  const negotiate = async (config: FrameCameraConfig) => {
    const connection = createPeer(config, view, dispatch);

    peer = connection;

    const offer = await connection.createOffer();

    await connection.setLocalDescription(offer);

    const started = await post(framePath('cameraSessions', { entity }), {
      offer: offer.sdp,
    });

    const { session } = FrameCameraStartedSchema.parse(await started.json());

    if (closed) {
      send(framePath('cameraSession', { session }), { method: 'DELETE' }).catch(() => {});

      return;
    }

    dispatch({ type: 'started', session });
    events = followSession(
      session,
      connection,
      dispatch,
      () => closed || state.phase === 'closed',
      stopMedia,
    );

    const { onStats } = view;

    if (onStats) {
      stats = setInterval(() => {
        connection.getStats().then(
          (report) => onStats(readStats(report.values())),
          () => {},
        );
      }, STATS_MS);
    }
  };

  view.onState(state);
  request(framePath('cameraConfig', { entity }))
    .then((response): Promise<unknown> => response.json())
    .then((config) => (closed ? undefined : negotiate(FrameCameraConfigSchema.parse(config))))
    .catch((error: unknown) => {
      if (!closed) dispatch({ type: 'failed', message: message(error) });
    });

  return () => {
    if (closed) return;

    closed = true;
    events?.close();
    stopMedia();

    if (state.session) {
      send(framePath('cameraSession', { session: state.session }), {
        method: 'DELETE',
        keepalive: true,
      }).catch(() => {});
    }

    dispatch({ type: 'closed', reason: 'closed' });
  };
};
