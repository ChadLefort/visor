import { useEffect, useRef, useState } from 'react';

import { playBlocked } from './signalling';
import { Waiting } from './Waiting';

import './live-video.css';

// No poster: before its first frame WebView would draw a grey box with a big play button instead.
const NO_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * A camera's stream, muted, with the mascot scanning until its first frame shows and, if the
 * connection fails, what failed and **Try again**. If the browser wants a touch before it plays, a
 * button asks for one. How the video fits its box is the caller's `className`.
 */
export const LiveVideo = ({
  stream,
  label,
  className,
  error,
  onRetry,
}: {
  stream: MediaStream | undefined;
  label: string;
  className: string;
  /** What failed, once the connection has. */
  error: string | undefined;
  onRetry: () => void;
}) => {
  const video = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  // The stream whose first frame is showing; a new one, as after a retry, waits again.
  const [framed, setFramed] = useState<MediaStream>();

  useEffect(() => {
    const element = video.current;

    if (!element || !stream) return undefined;

    element.srcObject = stream;
    // Muted video may play without a touch; if this WebView still wants one, the button asks.
    element.play().catch((reason: unknown) => {
      if (playBlocked(reason)) setBlocked(true);
    });

    return () => {
      element.srcObject = null;
    };
  }, [stream]);

  const play = () => {
    setBlocked(false);
    video.current?.play().catch(() => setBlocked(true));
  };

  const showing = stream !== undefined && framed === stream;

  return (
    <>
      <video
        ref={video}
        className={className}
        aria-label={label}
        poster={NO_POSTER}
        autoPlay
        muted
        playsInline
        onLoadedData={() => setFramed(stream)}
        onPlaying={() => {
          setBlocked(false);
          setFramed(stream);
        }}
      />
      {error !== undefined || !showing ? <Waiting error={error} onRetry={onRetry} /> : null}
      {blocked ? (
        <button type="button" className="camera-play" onClick={play}>
          Tap to play
        </button>
      ) : null}
    </>
  );
};
