import { describe, expect, test } from 'bun:test';

import {
  type CameraAction,
  cameraFromPath,
  type CameraState,
  INITIAL_CAMERA,
  keepVideoFeedback,
  parseCameraEvent,
  playBlocked,
  readStats,
  remoteCandidate,
  signal,
} from './signalling';

const SESSION = '2f1d3c4b-5a69-4788-9a0b-1c2d3e4f5a6b';
const FIRST = { candidate: 'candidate:1 1 udp 1 192.0.2.9 40000 typ host', sdpMid: '0' };
const SECOND = { candidate: 'candidate:2 1 udp 1 192.0.2.9 40001 typ host', sdpMid: '1' };

const sdp = (...lines: string[]) => `${lines.join('\r\n')}\r\n`;

// What the frame's WebView offers to receive, cut down: VP8 first, then H.264 it can only decode.
const OFFER = sdp(
  'v=0',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111',
  'a=rtpmap:111 opus/48000/2',
  'm=video 9 UDP/TLS/RTP/SAVPF 96 97 100 101 106 107',
  'a=rtpmap:96 VP8/90000',
  'a=rtcp-fb:96 goog-remb',
  'a=rtpmap:97 rtx/90000',
  'a=fmtp:97 apt=96',
  'a=rtpmap:100 H264/90000',
  'a=rtpmap:101 rtx/90000',
  'a=rtpmap:106 H264/90000',
  'a=rtpmap:107 rtx/90000',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
);

// Nest's answer to it: H.264 alone, one payload type's lines written more than once.
const NEST_VIDEO = [
  'a=mid:1',
  'a=sendonly',
  'a=rtpmap:100 H264/90000',
  'a=rtcp-fb:100 transport-cc',
  'a=rtcp-fb:100 nack',
  'a=rtcp-fb:100 nack pli',
  'a=rtpmap:101 rtx/90000',
  'a=fmtp:101 apt=100',
  'a=rtpmap:100 H264/90000',
  'a=rtcp-fb:100 transport-cc',
  'a=rtcp-fb:100 nack',
  'a=rtcp-fb:100 nack pli',
  'a=rtpmap:101 rtx/90000',
  'a=fmtp:101 apt=100',
];

const NEST_AUDIO = ['v=0', 'm=audio 19305 UDP/TLS/RTP/SAVPF 111', 'a=rtcp-fb:111 transport-cc'];
const NEST_DATA = ['m=application 9 DTLS/SCTP 5000', 'a=mid:2'];

const ANSWER = sdp(
  ...NEST_AUDIO,
  'm=video 9 UDP/TLS/RTP/SAVPF 100 101 100 101',
  ...NEST_VIDEO,
  ...NEST_DATA,
);

// Runs actions in order, gathering every candidate the page would send.
const run = (actions: CameraAction[], from: CameraState = INITIAL_CAMERA) =>
  actions.reduce(
    ({ state, sent }, action) => {
      const next = signal(state, action);

      return { state: next.state, sent: [...sent, ...next.send] };
    },
    { state: from, sent: [] as unknown[] },
  );

describe('the camera page signalling', () => {
  test('holds candidates until Visor names the session, then sends them in order', () => {
    const before = run([
      { type: 'local-candidate', candidate: FIRST },
      { type: 'local-candidate', candidate: SECOND },
    ]);

    expect(before.sent).toEqual([]);
    expect(before.state.queued).toEqual([FIRST, SECOND]);

    const after = run(
      [
        { type: 'started', session: SESSION },
        { type: 'local-candidate', candidate: { candidate: '', sdpMid: '0' } },
        { type: 'local-candidate', candidate: { ...FIRST, candidate: 'candidate:3' } },
      ],
      before.state,
    );

    // The empty candidate that ends gathering is never sent.
    expect(after.sent).toEqual([FIRST, SECOND, { ...FIRST, candidate: 'candidate:3' }]);
    expect(after.state).toMatchObject({ phase: 'answering', session: SESSION, queued: [] });
  });

  test('goes from answer to connecting to live as the connection comes up', () => {
    const { state } = run([
      { type: 'started', session: SESSION },
      { type: 'answered' },
      { type: 'connection', state: 'connecting' },
    ]);

    expect(state).toMatchObject({ phase: 'connecting', connection: 'connecting' });
    expect(signal(state, { type: 'connection', state: 'connected' }).state.phase).toBe('playing');
    expect(signal(state, { type: 'connection', state: 'failed' }).state).toMatchObject({
      phase: 'failed',
      error: 'The connection to the camera failed.',
    });
  });

  test('stays failed or closed whatever comes after', () => {
    const failed = run([
      { type: 'started', session: SESSION },
      { type: 'failed', message: 'Nest said no' },
      { type: 'connection', state: 'connected' },
      { type: 'local-candidate', candidate: FIRST },
    ]);

    expect(failed.state).toMatchObject({ phase: 'failed', error: 'Nest said no' });
    expect(failed.sent).toEqual([]);

    const expired = run([{ type: 'closed', reason: 'expired' }, { type: 'answered' }]);

    expect(expired.state).toMatchObject({
      phase: 'closed',
      error: 'The view ends after 10 minutes.',
    });
    expect(run([{ type: 'closed', reason: 'closed' }]).state.error).toBeUndefined();
  });

  test('reads the camera from the page path', () => {
    expect(cameraFromPath('/frame/camera/camera.front_gate_doorbell')).toBe(
      'camera.front_gate_doorbell',
    );
    expect(cameraFromPath('/frame/camera/light.kitchen')).toBeUndefined();
    expect(cameraFromPath('/frame/camera/camera.a%2F..')).toBeUndefined();
    expect(cameraFromPath('/frame/camera/%E0%A4%A')).toBeUndefined();
    expect(cameraFromPath('/frame/')).toBeUndefined();
  });

  test('checks session events and drops what is not one', () => {
    expect(parseCameraEvent('answer', '{"answer":"v=0"}')).toEqual({
      event: 'answer',
      data: { answer: 'v=0' },
    });
    expect(parseCameraEvent('closed', '{"reason":"expired"}')).toEqual({
      event: 'closed',
      data: { reason: 'expired' },
    });
    expect(parseCameraEvent('answer', '{}')).toBeUndefined();
    expect(parseCameraEvent('answer', 'not json')).toBeUndefined();
    expect(parseCameraEvent('toString', '{}')).toBeUndefined();
  });

  test('gives a camera candidate without a media line the first one', () => {
    expect(remoteCandidate({ candidate: 'candidate:9' })).toEqual({
      candidate: 'candidate:9',
      sdpMid: '0',
      sdpMLineIndex: null,
    });
    expect(remoteCandidate({ candidate: 'candidate:9', sdpMLineIndex: 1 })).toEqual({
      candidate: 'candidate:9',
      sdpMid: null,
      sdpMLineIndex: 1,
    });
  });

  test("names the offer's VP8 last in the answer's video, with the answer's own feedback", () => {
    expect(keepVideoFeedback(OFFER, ANSWER)).toBe(
      sdp(
        ...NEST_AUDIO,
        'm=video 9 UDP/TLS/RTP/SAVPF 100 101 100 101 96',
        ...NEST_VIDEO,
        'a=rtpmap:96 VP8/90000',
        'a=rtcp-fb:96 transport-cc',
        'a=rtcp-fb:96 nack',
        'a=rtcp-fb:96 nack pli',
        ...NEST_DATA,
      ),
    );
  });

  test('names VP8 in an answer whose video comes last, or whose lines end in a bare newline', () => {
    const last = sdp(...NEST_AUDIO, 'm=video 9 UDP/TLS/RTP/SAVPF 100', 'a=rtcp-fb:100 nack');

    expect(keepVideoFeedback(OFFER, last)).toBe(
      sdp(
        ...NEST_AUDIO,
        'm=video 9 UDP/TLS/RTP/SAVPF 100 96',
        'a=rtcp-fb:100 nack',
        'a=rtpmap:96 VP8/90000',
        'a=rtcp-fb:96 nack',
      ),
    );

    const bare = (text: string) => text.replaceAll('\r\n', '\n');

    expect(keepVideoFeedback(bare(OFFER), bare(ANSWER))).toBe(
      bare(keepVideoFeedback(OFFER, ANSWER)),
    );
  });

  test('leaves an answer alone when it has nothing to add, or nowhere to add it', () => {
    const named = keepVideoFeedback(OFFER, ANSWER);
    const audioOnly = sdp(...NEST_AUDIO);

    // Already named: a second pass changes nothing.
    expect(keepVideoFeedback(OFFER, named)).toBe(named);
    expect(keepVideoFeedback(OFFER.replace('VP8', 'VP9'), ANSWER)).toBe(ANSWER);
    expect(keepVideoFeedback(audioOnly, ANSWER)).toBe(ANSWER);
    expect(keepVideoFeedback('', ANSWER)).toBe(ANSWER);
    expect(keepVideoFeedback(OFFER, audioOnly)).toBe(audioOnly);
    expect(keepVideoFeedback(OFFER, sdp(...NEST_AUDIO, 'm=video 0 UDP/TLS/RTP/SAVPF'))).toBe(
      sdp(...NEST_AUDIO, 'm=video 0 UDP/TLS/RTP/SAVPF'),
    );
    expect(keepVideoFeedback(OFFER, 'not a description')).toBe('not a description');
  });

  test('asks for a touch only when the browser refuses to play, not when a play is interrupted', () => {
    expect(playBlocked(new DOMException('Needs a gesture', 'NotAllowedError'))).toBe(true);
    expect(playBlocked(new DOMException('Interrupted by a new load', 'AbortError'))).toBe(false);
    expect(playBlocked(undefined)).toBe(false);
  });

  test("reads the video's size, frames, codec and decoder from getStats", () => {
    const report = new Map<string, Record<string, unknown>>([
      ['A', { id: 'A', type: 'inbound-rtp', kind: 'audio', codecId: 'C1' }],
      [
        'V',
        {
          id: 'V',
          type: 'inbound-rtp',
          kind: 'video',
          codecId: 'C2',
          frameWidth: 1600,
          frameHeight: 1200,
          framesDecoded: 412,
          framesPerSecond: 15,
          decoderImplementation: 'ExternalDecoder',
        },
      ],
      ['C2', { id: 'C2', type: 'codec', mimeType: 'video/H264' }],
    ]);

    expect(readStats(report.values())).toEqual({
      width: 1600,
      height: 1200,
      framesDecoded: 412,
      fps: 15,
      codec: 'video/H264',
      decoder: 'ExternalDecoder',
    });
    expect(readStats([])).toEqual({});
  });
});
