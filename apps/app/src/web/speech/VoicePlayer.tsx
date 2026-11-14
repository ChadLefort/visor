import type { VoiceClip } from '@visor/shared/speech';
import { Button } from '@visor/ui/controls';
import { Pause, Play } from 'lucide-react';
import { type CSSProperties, type FC, type RefObject, useEffect, useRef, useState } from 'react';
import { Slider, SliderThumb, SliderTrack } from 'react-aria-components';
import { createStore } from 'zustand';

import './assets/voice.css';

const BARS = 48;

/** The clip playing, which another pauses as it starts, so two never talk over each other. */
const nowPlaying = createStore<{ audio?: HTMLAudioElement }>()(() => ({}));

// Discord-style bars: the 256-step waveform squeezed to fit, loudest bar at full height.
const barsOf = (waveform: string) => {
  const steps = [...atob(waveform)].map((char) => char.charCodeAt(0));

  const bars = Array.from({ length: BARS }, (_, bar) =>
    Math.max(
      0,
      ...steps.slice(
        Math.floor((bar * steps.length) / BARS),
        Math.floor(((bar + 1) * steps.length) / BARS),
      ),
    ),
  );

  const loudest = Math.max(1, ...bars);

  return bars.map((bar) => Math.max(0.12, bar / loudest));
};

const clock = (seconds: number) => {
  const whole = Math.max(0, Math.round(seconds));

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

// Ten times a second is smooth enough for a playhead over a few seconds of bars.
const PLAYHEAD_MS = 100;

const usePlayhead = (audio: RefObject<HTMLAudioElement | null>, playing: boolean) => {
  const [position, setPosition] = useState(0);

  useEffect(() => {
    if (!playing) return;

    const timer = setInterval(() => setPosition(audio.current?.currentTime ?? 0), PLAYHEAD_MS);

    return () => clearInterval(timer);
  }, [audio, playing]);

  return [position, setPosition] as const;
};

const usePlaying = (audio: RefObject<HTMLAudioElement | null>) => {
  const [playing, setPlaying] = useState(false);
  const started = useRef(false);

  const pause = () => {
    audio.current?.pause();
    setPlaying(false);
  };

  // Browsers may block playing before a press; then the button simply waits for one.
  const play = () => {
    started.current = true;

    const other = nowPlaying.getState().audio;

    // Its own pause event tells that player it stopped.
    if (other !== audio.current) other?.pause();

    nowPlaying.setState({ audio: audio.current ?? undefined });
    void audio.current
      ?.play()
      .then(() => setPlaying(true))
      .catch(() => {});
  };

  const startOnce = () => {
    if (!started.current) play();
  };

  return { playing, setPlaying, pause, play, startOnce };
};

const usePlayback = () => {
  const audio = useRef<HTMLAudioElement>(null);
  const { playing, setPlaying, pause, play, startOnce } = usePlaying(audio);
  const [position, setPosition] = usePlayhead(audio, playing);

  useEffect(() => () => audio.current?.pause(), [audio]);

  const controls = {
    playing,
    position,
    toggle: () => (playing ? pause() : play()),
    start: startOnce,
    seek: (seconds: number) => {
      if (audio.current) audio.current.currentTime = seconds;

      setPosition(seconds);
    },
    /** The system's media keys or another clip can pause it too. */
    paused: () => setPlaying(false),
    ended: () => {
      setPlaying(false);
      setPosition(0);
    },
  };

  return [audio, controls] as const;
};

type VoiceWaveProps = {
  clip: VoiceClip;
  label: string;
  position: number;
  onChange: (seconds: number) => void;
};

const VoiceWave: FC<VoiceWaveProps> = ({ clip, label, position, onChange }) => {
  const bars = barsOf(clip.waveform);
  const played = clip.seconds ? Math.min(1, position / clip.seconds) : 0;

  return (
    <Slider
      className="voice-wave"
      aria-label={`${label} position`}
      minValue={0}
      maxValue={clip.seconds || 1}
      step={0.1}
      value={position}
      onChange={onChange}
    >
      <SliderTrack
        className="voice-track"
        style={{ '--played': `${played * 100}%` } as CSSProperties}
      >
        {[false, true].map((done) => (
          <span
            key={String(done)}
            className="voice-bars"
            data-played={done || undefined}
            aria-hidden="true"
          >
            {bars.map((height, index) => (
              <span key={index} style={{ height: `${height * 100}%` }} />
            ))}
          </span>
        ))}
        <SliderThumb className="voice-playhead" />
      </SliderTrack>
    </Slider>
  );
};

type VoicePlayerProps = {
  clip: VoiceClip;
  label: string;
  /** Plays once loaded, for a preview someone just asked to hear. */
  autoPlay?: boolean;
};

/** A voice message the way Discord draws one: play, the waveform with a moving playhead, time. */
export const VoicePlayer: FC<VoicePlayerProps> = ({ clip, label, autoPlay }) => {
  const [audio, playback] = usePlayback();

  return (
    <div
      className="voice-player"
      data-playing={playback.playing || undefined}
      data-started={playback.playing || playback.position > 0 || undefined}
    >
      <audio
        ref={audio}
        aria-label={label}
        src={`/api/speech/clips/${clip.id}/audio`}
        preload={autoPlay ? 'auto' : 'none'}
        onCanPlay={autoPlay ? playback.start : undefined}
        onEnded={playback.ended}
        onPause={playback.paused}
      />
      <Button
        className="voice-play"
        aria-label={`${playback.playing ? 'Pause' : 'Play'} ${label}`}
        onPress={playback.toggle}
      >
        {playback.playing ? (
          <Pause size={16} fill="currentColor" />
        ) : (
          <Play size={16} fill="currentColor" />
        )}
      </Button>
      <VoiceWave clip={clip} label={label} position={playback.position} onChange={playback.seek} />
      <span className="voice-time">
        {playback.playing || playback.position ? clock(playback.position) : clock(clip.seconds)}
      </span>
    </div>
  );
};
