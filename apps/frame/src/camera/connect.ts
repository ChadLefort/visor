import {
  FrameCameraConfigSchema,
  FrameCameraEvents,
  FrameCameraStartedSchema,
} from '@visor/frame-shared/wire/camera';
import type {
  FrameCameraCandidate,
  FrameCameraConfig,
  FrameCameraEventName,
} from '@visor/frame-shared/wire/camera';
import { framePath } from '@visor/frame-shared/wire/frame';
import type * as z from 'zod/mini';

import { post, request, send, sendJson } from '../data/api';
import { parsed } from '../data/parsed';
import {
  INITIAL_CAMERA,
  keepVideoFeedback,
  readStats,
  remoteCandidate,
  signal,
} from './signalling';
import type { CameraAction, CameraState, CameraStats } from './signalling';

const STATS_MS = 1000;

type CameraEvents = { [N in FrameCameraEventName]: z.infer<(typeof FrameCameraEvents)[N]> };

const SCHEMAS: { [N in FrameCameraEventName]: z.ZodMiniType<CameraEvents[N]> } = FrameCameraEvents;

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

  const on = <N extends FrameCameraEventName>(name: N, handle: (data: CameraEvents[N]) => void) =>
    source.addEventListener(name, (received) => {
      // oxlint-disable-next-line visor/comments -- how EventSource reports a dropped connection
      // The browser's own connection error is an `error` event too, but carries no data.
      const data = parsed(SCHEMAS[name], String(received.data));

      if (data) handle(data);
    });

  on('answer', ({ answer }) => {
    peer
      .setRemoteDescription({
        type: 'answer',
        sdp: keepVideoFeedback(peer.localDescription?.sdp ?? '', answer),
      })
      .then(() => dispatch({ type: 'answered' }), fail);
  });
  on('candidate', (candidate) => {
    peer.addIceCandidate(remoteCandidate(candidate)).catch(() => {});
  });
  on('error', (error) => fail(new Error(error.message)));
  on('closed', ({ reason }) => {
    dispatch({ type: 'closed', reason });
    source.close();
    onEnd();
  });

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
