import type { Device, DeviceInput } from '@visor/shared/devices';
import { Button } from '@visor/ui/controls';
import { AlertCircle } from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';

import { DeviceMessage, DeviceShell, ScreenBones } from './DeviceShell';
import { rememberShape, useScreenShape } from './state';
import { startStream, type StreamStatus } from './stream';

type DeviceScreenProps = {
  device: Device;
  send: (input: DeviceInput) => void;
};

// Where a pointer is on the shown frame, from 0 to 1 each way.
const pointOn = (event: PointerEvent<HTMLElement>) => {
  const box = event.currentTarget.getBoundingClientRect();
  const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

  return {
    x: clamp((event.clientX - box.left) / box.width),
    y: clamp((event.clientY - box.top) / box.height),
  };
};

// The app's own shortcuts stay with Visor; everything else types on the device. Vim navigation
// takes the pane keys, as the owner bound them, before they get here.
const keepsKey = (event: KeyboardEvent) => event.metaKey;

type StreamState = {
  status: StreamStatus;
  detail?: string;
  mjpeg?: string;
  /** A frame showed, so a stream that drops keeps its last picture while it reconnects. */
  painted?: boolean;
};

const useStream = (device: Device, canvas: RefObject<HTMLCanvasElement | null>) => {
  const [state, setState] = useState<StreamState>({ status: 'connecting' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const element = canvas.current;

    if (!element) return;

    return startStream(device.id, device.platform, element, {
      onStatus: (status, detail) =>
        setState((current) => ({
          ...current,
          status,
          detail,
          painted: current.painted || status === 'streaming',
        })),
      onSize: (width, height) => rememberShape(device.id, width / height),
      onMjpeg: (mjpeg) => setState({ status: 'connecting', mjpeg }),
    });
  }, [device.id, device.platform, canvas, attempt]);

  return { ...state, retry: () => setAttempt(attempt + 1) };
};

// What the screen says until its picture shows, or while it comes back.
const waitingText = (stream: StreamState, device: Device) => {
  if (stream.painted) return 'Reconnecting…';

  return stream.status === 'waiting' ? 'Waiting for the screen…' : `Connecting to ${device.name}…`;
};

const StreamMessage: FC<{ stream: ReturnType<typeof useStream>; device: Device }> = ({
  stream,
  device,
}) => {
  if (stream.status === 'streaming') return null;

  if (stream.status === 'error')
    return (
      <DeviceMessage
        icon={AlertCircle}
        tone="danger"
        title="Can't show the screen"
        action={
          <Button className="button" onPress={stream.retry}>
            Try again
          </Button>
        }
      >
        {stream.detail}
      </DeviceMessage>
    );

  const message = <DeviceMessage title={waitingText(stream, device)} />;

  // The last picture stays behind it, dimmed; MJPEG paints over the bones once it has a frame.
  return stream.painted ? message : <ScreenBones>{message}</ScreenBones>;
};

/** The device's live screen: one control that takes the pointer as touches and keys as typing. */
export const DeviceScreen: FC<DeviceScreenProps> = ({ device, send }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stream = useStream(device, canvas);
  const touching = useRef(false);

  const touch = (phase: 'begin' | 'move' | 'end', event: PointerEvent<HTMLElement>) =>
    send({ type: 'touch', phase, ...pointOn(event) });

  const key = (phase: 'down' | 'up', event: KeyboardEvent<HTMLElement>) => {
    if (keepsKey(event)) return;

    event.preventDefault();
    event.stopPropagation();

    send({ type: 'key', phase, code: event.code, key: event.key });
  };

  const lift = (event: PointerEvent<HTMLElement>) => {
    if (!touching.current) return;

    touching.current = false;
    touch('end', event);
  };

  const handlers = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      event.currentTarget.focus();
      event.currentTarget.setPointerCapture(event.pointerId);
      touching.current = true;
      touch('begin', event);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (touching.current) touch('move', event);
    },
    onPointerUp: lift,
    onPointerCancel: lift,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => key('down', event),
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => key('up', event),
  };

  const label = `${device.name} screen`;
  const shape = useScreenShape(device);

  return (
    <DeviceShell shape={shape} status={stream.status} painted={stream.painted}>
      <StreamMessage stream={stream} device={device} />
      {stream.mjpeg ? (
        <img
          className="device-screen"
          src={stream.mjpeg}
          alt={label}
          tabIndex={0}
          draggable={false}
          data-vim-scope
          onLoad={(event) =>
            rememberShape(
              device.id,
              event.currentTarget.naturalWidth / event.currentTarget.naturalHeight,
            )
          }
          {...handlers}
        />
      ) : (
        <canvas
          ref={canvas}
          className="device-screen"
          aria-label={label}
          tabIndex={0}
          data-vim-scope
          {...handlers}
        />
      )}
    </DeviceShell>
  );
};
