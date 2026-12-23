import '../wallpaper/wallpaper.css';
import './features.css';

import { useRef } from 'react';

import artifact from '../media/artifact.webp';
import guided from '../media/guided.webp';
import iphone from '../media/iphone.webp';
import { useInView } from '../motion/useInView';
import { TerminalArt } from './FeatureArt';

const FEATURES = [
  {
    src: artifact,
    crop: { x: 0.05, y: 0.06, width: 0.72 },
    title: 'Try ideas before you build them',
    text: 'Ask for options and Visor mocks them up as a live artifact. Pick one with a click.',
  },
  {
    src: iphone,
    crop: { x: 0.33, y: 0.13, width: 0.67 },
    title: 'Run it in a simulator',
    text: 'Boot iOS simulators and Android emulators beside the conversation, then tap, scroll and type.',
  },
  {
    src: guided,
    crop: { x: 0.5, y: 0, width: 0.5 },
    title: 'Review with a guide',
    text: "On a pull request's files, an agent walks you through the hot spots worth a human look, most important first.",
  },
  {
    art: TerminalArt,
    title: 'Or stay in the terminal',
    text: 'Run visor chat for the same chats, runs and Git. Already have Claude Code or Codex open in Rex? Read it as a chat.',
  },
];

const Shot = ({ feature }: { feature: (typeof FEATURES)[number] }) => {
  if ('art' in feature && feature.art) return <feature.art />;

  if (!feature.src || !feature.crop) return null;

  const { x, y, width } = feature.crop;

  return (
    <div className="shot">
      <img
        src={feature.src.src}
        alt=""
        loading="lazy"
        width={feature.src.width}
        height={feature.src.height}
        style={{ width: `${100 / width}%`, translate: `${-x * 100}% ${-y * 100}%` }}
      />
    </div>
  );
};

export const Features = () => {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, 0.05);

  return (
    <section
      ref={ref}
      id="features"
      className={`band features${seen ? ' in' : ''}`}
      aria-labelledby="features-title"
    >
      <h2 id="features-title" className="display">
        What else it does
      </h2>
      <ul className="bento">
        {FEATURES.map((feature, index) => (
          <li
            key={feature.title}
            className="feature"
            style={{ transitionDelay: `${(index % 2) * 80}ms` }}
          >
            <div className="wallpaper feature-stage" aria-hidden="true">
              <Shot feature={feature} />
            </div>
            <h3>{feature.title}</h3>
            <p>{feature.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
};
