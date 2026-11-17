import { record } from '@visor/shared/json-shape';

import type { FakeHomeOptions } from './fake-home.fixture';

type Send = (message: unknown) => void;

export const FAKE_ICE = { urls: ['stun:127.0.0.1:3478'] };
export const FAKE_ANSWER = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\n';

export const FAKE_REMOTE_CANDIDATE = {
  candidate: 'candidate:1 1 udp 2130706431 127.0.0.1 50000 typ host',
  sdpMLineIndex: 0,
};

/**
 * Home Assistant's WebRTC camera commands for `startFakeHome({ commands })`: each offer is named
 * a session and answered with `FAKE_ANSWER` and one candidate, unless `answer` is false. With
 * `nameLater`, the session is named only when `name()` is called.
 */
export const fakeCameras = ({
  cameras = ['camera.front_door'],
  answer = true,
  nameLater = false,
} = {}) => {
  const offers = new Map<number, { session: string; entity: string; send: Send }>();
  const candidates: { session: string; candidate: Record<string, unknown> }[] = [];
  const closed: string[] = [];
  let sessions = 0;

  const result = (send: Send, id: unknown, value: unknown = null) =>
    send({ id, type: 'result', success: true, result: value });

  const refuse = (send: Send, id: unknown, message: string) =>
    send({ id, type: 'result', success: false, error: { code: 'home_assistant_error', message } });

  const named = (id: number, session: string, send: Send) => {
    send({ id, type: 'event', event: { type: 'session', session_id: session } });

    if (!answer) return;

    send({ id, type: 'event', event: { type: 'answer', answer: FAKE_ANSWER } });
    send({ id, type: 'event', event: { type: 'candidate', candidate: FAKE_REMOTE_CANDIDATE } });
  };

  const offer = (message: Record<string, unknown>, send: Send) => {
    const id = Number(message.id);
    const session = `S${++sessions}`;

    offers.set(id, { session, entity: String(message.entity_id), send });
    result(send, id);

    if (!nameLater) named(id, session, send);
  };

  const commands: NonNullable<FakeHomeOptions['commands']> = (message, send) => {
    const known = cameras.includes(String(message.entity_id));

    switch (message.type) {
      case 'camera/webrtc/get_client_config':
        if (known)
          result(send, message.id, {
            configuration: { iceServers: [FAKE_ICE] },
            dataChannel: 'dataSendChannel',
          });
        else refuse(send, message.id, `Camera not found: ${String(message.entity_id)}`);

        return true;
      case 'camera/webrtc/offer':
        if (known) offer(message, send);
        else refuse(send, message.id, 'Camera not found');

        return true;
      case 'camera/webrtc/candidate':
        candidates.push({
          session: String(message.session_id),
          candidate: record(message.candidate),
        });
        result(send, message.id);

        return true;
      case 'unsubscribe_events': {
        const found = offers.get(Number(message.subscription));

        if (!found) return false;

        offers.delete(Number(message.subscription));
        closed.push(found.session);
        result(send, message.id);

        return true;
      }
      default:
        return false;
    }
  };

  return {
    commands,
    /** The frame's candidates, by Home Assistant's session. */
    candidates,
    /** Sessions whose subscription ended. */
    closed,
    /** Sessions still subscribed. */
    open: () => [...offers.values()].map(({ session }) => session),
    /** Names every open offer's session, for a fake made with `nameLater`. */
    name: () => {
      for (const [id, { session, send }] of offers) named(id, session, send);
    },
    /** An event on every open offer, as the camera sends one. */
    push: (event: Record<string, unknown>) => {
      for (const [id, { send }] of offers) send({ id, type: 'event', event });
    },
  };
};
