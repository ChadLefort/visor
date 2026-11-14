import type { FrameVoice } from '@visor/shared/frame';
import type { CSSProperties } from 'react';

import { usePanelLook } from '../idle/panel';
import { useNightClock } from '../idle/useNightClock';
import { Icon } from '../ui/Icon';
import { Sentinel } from '../ui/Sentinel';

import './voice.css';

const BARS = Array.from({ length: 15 }, (_, index) => ({
  animationDuration: `${(0.32 + ((index * 37) % 7) * 0.07).toFixed(2)}s`,
  animationDelay: `${(-((index * 53) % 11) * 0.06).toFixed(2)}s`,
}));

// Past this many words a reply shows whole, rather than starting dozens of animations at once.
const REVEAL_WORDS = 40;

const Reply = ({ text }: { text: string }) => {
  const words = text.split(/\s+/).filter(Boolean);

  if (words.length > REVEAL_WORDS) return <p className="voice-said">{text}</p>;

  return (
    <p className="voice-said" aria-label={text}>
      {words.map((word, index) => (
        <span
          // Words repeat, and a reply's words never reorder.
          key={index}
          className="voice-word"
          aria-hidden="true"
          style={{ animationDelay: `${(0.2 + index * 0.28).toFixed(2)}s` } satisfies CSSProperties}
        >
          {word}
        </span>
      ))}
    </p>
  );
};

const Words = ({ voice }: { voice: FrameVoice }) => {
  switch (voice.phase) {
    case 'listening':
      return (
        <p className="voice-said">
          {voice.heard}
          <span className="voice-caret" />
        </p>
      );
    case 'thinking':
      return (
        <>
          {voice.heard && <p className="voice-heard">{voice.heard}</p>}
          <div className="voice-status">
            <svg
              className="voice-spin"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
            Thinking
          </div>
        </>
      );
    case 'speaking':
      return voice.reply ? <Reply text={voice.reply} /> : null;
    default:
      return voice.reply ? <p className="voice-said">{voice.reply}</p> : null;
  }
};

const LABELS = {
  idle: 'Visor answered',
  listening: 'Visor is listening',
  thinking: 'Visor is thinking',
  speaking: 'Visor is speaking',
} as const;

/**
 * Sentinel with what the satellite heard and what Visor said. Its loops run only during a phase:
 * the pupil steps a mark pixel at a time, the halo's opacity follows, and the bars meter the voice.
 */
export const VoiceOverlay = ({
  voice,
  full,
  onClose,
}: {
  voice: FrameVoice;
  full: boolean;
  onClose: () => void;
}) => {
  const nightClock = useNightClock();
  // Docked over the night clock, the panel stays dark in a light theme too.
  const dark = !full && nightClock;
  const panel = usePanelLook();

  return (
    <section
      className={`voice ${full ? 'is-full' : 'is-docked'} is-${voice.phase}${dark ? ' is-night' : ''}`}
      // Over the photos, the idle cards' panel: as see-through, and blurred when theirs are.
      style={full || dark ? undefined : { ...panel.vars, ...panel.blur }}
      aria-label={
        voice.satellite ? `${LABELS[voice.phase]}, ${voice.satellite}` : LABELS[voice.phase]
      }
      aria-live="polite"
    >
      {full && (
        <button
          type="button"
          className="icon-button voice-close"
          aria-label="Close"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      )}
      <div className="voice-mark">
        <span className="voice-halo" />
        <Sentinel size={full ? 320 : 128} />
      </div>
      {full && (
        <div className="voice-bars" aria-hidden="true">
          {BARS.map((style, index) => (
            <span key={index} className="voice-bar" style={style} />
          ))}
        </div>
      )}
      <div className="voice-words">
        <Words voice={voice} />
      </div>
      {!full && (
        <button type="button" className="voice-dismiss" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      )}
    </section>
  );
};
