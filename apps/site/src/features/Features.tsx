import '../wallpaper/wallpaper.css';
import './features.css';

import { useRef } from 'react';

import artifact from '../media/artifact.webp';
import browser from '../media/browser.webp';
import btw from '../media/btw.webp';
import editor from '../media/editor.webp';
import guided from '../media/guided.webp';
import iphone from '../media/iphone.webp';
import pullRequest from '../media/linked-pr.webp';
import { useInView } from '../motion/useInView';
import { CouncilArt, TerminalArt, TerminalChatArt } from './FeatureArt';

// Each card's width in a six-column bento: a wide and a narrow, the reverse, a row of thirds, one
// across the whole row, then the terminals. A crop is the part of the picture to show, in shares of it.
const FEATURES = [
  {
    span: 4,
    src: btw,
    crop: { x: 0.225, y: 0.1, width: 0.775 },
    title: 'Talk it through',
    text: 'Reply in the conversation, attach a screenshot, or /btw to ask on the side without interrupting.',
  },
  {
    span: 2,
    src: artifact,
    crop: { x: 0.05, y: 0.06, width: 0.64 },
    title: 'Try ideas before you build them',
    text: 'Ask for options and Visor mocks them up as a live artifact. Pick one with a click.',
  },
  {
    span: 2,
    src: browser,
    crop: { x: 0.12, y: 0.07, width: 0.7 },
    title: 'Then see it built',
    text: 'Pick an element or draw on the page, and Visor gets the selector, styles and screenshot.',
  },
  {
    span: 4,
    src: iphone,
    crop: { x: 0.235, y: 0.13, width: 0.765 },
    title: 'And in a simulator',
    text: 'Boot iOS simulators and Android emulators beside the conversation, then tap, scroll and type.',
  },
  {
    span: 2,
    src: guided,
    crop: { x: 0.56, y: 0, width: 0.44 },
    title: 'Guided review',
    text: "On a pull request's files, an agent walks you through the hot spots worth a human look, most important first.",
  },
  {
    span: 2,
    art: CouncilArt,
    title: 'Get a second opinion',
    text: 'Two models review the same change and a third checks what they found. You pick what to fix.',
  },
  {
    span: 2,
    src: pullRequest,
    crop: { x: 0.225, y: 0.06, width: 0.54 },
    title: 'Then merge it yourself',
    text: 'Read the review, checks and stack, then merge from the app. Agents never merge. You do.',
  },
  {
    span: 6,
    src: editor,
    crop: { x: 0.05, y: 0.1, width: 0.95 },
    title: 'Ask in the code',
    text: "Comment on a line or selection in the editor and send it to the conversation or a side chat. Definitions, references and diagnostics come from TypeScript's own language server.",
  },
  {
    span: 4,
    art: TerminalArt,
    title: 'Or stay in the terminal',
    text: 'Run visor chat for the same chats, runs and Git, all from the keyboard and in your theme.',
  },
  {
    span: 2,
    art: TerminalChatArt,
    title: 'Read a terminal agent as a chat',
    text: 'Running Claude Code or Codex in Rex? Switch the session to a chat, on your iPhone too.',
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
            className={`feature span-${feature.span}`}
            style={{ transitionDelay: `${(index % 3) * 80}ms` }}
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
