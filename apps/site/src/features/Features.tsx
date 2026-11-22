import { useRef } from 'react';

import artifact from '../media/artifact.webp';
import browser from '../media/browser.webp';
import btw from '../media/btw.webp';
import editor from '../media/editor.webp';
import frame from '../media/frame.webp';
import guided from '../media/guided.webp';
import iphone from '../media/iphone.webp';
import pullRequest from '../media/linked-pr.webp';
import phone from '../media/phone-app.webp';
import terminal from '../media/terminal.webp';
import todos from '../media/todos.webp';
import { useInView } from '../motion/useInView';

// Each card's width in a six-column bento: a wide and a narrow, the reverse, a row of thirds, one
// across the whole row, then the phone standing two rows tall beside two wide ones.
const FEATURES = [
  {
    span: 4,
    src: btw,
    title: 'Talk it through',
    text: 'Reply in the conversation, attach a screenshot, or /btw to ask on the side without interrupting.',
  },
  {
    span: 2,
    src: artifact,
    title: 'Try ideas before you build them',
    text: 'Ask for options and Visor mocks them up as a live artifact. Pick one with a click.',
  },
  {
    span: 2,
    src: browser,
    title: 'Then see it built',
    text: 'A browser pane beside the chat. Pick an element and Visor gets the selector, styles and screenshot.',
  },
  {
    span: 4,
    src: iphone,
    title: 'And in a simulator',
    text: 'Boot iOS simulators and Android emulators beside the conversation, then tap, scroll and type.',
  },
  {
    span: 2,
    src: guided,
    title: 'Guided review',
    text: "On a pull request's files, an agent walks you through the hot spots worth a human look, most important first.",
  },
  {
    span: 2,
    src: pullRequest,
    title: 'Then merge it yourself',
    text: 'Read the review, checks and stack, then merge from the app. Agents never merge. You do.',
  },
  {
    span: 2,
    src: todos,
    // Its Start buttons and the work going are on the right of the list.
    position: 'top right',
    title: 'And start the next one',
    text: 'Pick a Jira ticket from your board or a todo from your list. Start it and its conversation opens.',
  },
  {
    span: 6,
    src: editor,
    title: 'Ask in the code',
    text: "Comment on a line or selection in the editor and send it to the conversation or a side chat. Definitions, references and diagnostics come from TypeScript's own language server.",
  },
  {
    span: 4,
    src: frame,
    title: 'And at a glance',
    text: 'An Android tablet app shows your photos, then your day, home and servers at a tap.',
  },
  {
    span: 2,
    src: phone,
    tall: true,
    title: 'And in your pocket',
    badge: 'TestFlight soon',
    text: 'A native iPhone app: chats, Needs you and a terminal, with Live Activities, widgets and Siri.',
  },
  {
    span: 4,
    src: terminal,
    title: 'Or stay in the terminal',
    text: 'The visor CLI opens a TUI: what needs you, your running worktrees and AI usage, in your theme.',
  },
];

/** The rest of the app, each in a real screenshot. */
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
            className={`feature span-${feature.span}${'tall' in feature ? ' tall' : ''}`}
            style={{ transitionDelay: `${(index % 3) * 80}ms` }}
          >
            <img
              src={feature.src.src}
              alt=""
              loading="lazy"
              width={feature.src.width}
              height={feature.src.height}
              style={'position' in feature ? { objectPosition: feature.position } : undefined}
            />
            <h3>
              {feature.title}
              {'badge' in feature && <span className="feature-badge">{feature.badge}</span>}
            </h3>
            <p>{feature.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
};
