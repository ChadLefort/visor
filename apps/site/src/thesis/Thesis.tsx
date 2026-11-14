import { SentinelMark } from '@visor/ui/SentinelMark';
import { useRef } from 'react';

import conversation from '../media/linked-conversation.webp';
import iphone from '../media/linked-device.webp';
import jira from '../media/linked-jira.webp';
import pullRequest from '../media/linked-pr.webp';
import sideChat from '../media/linked-side.webp';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { useInView } from '../motion/useInView';

/** Each view, where it sits around the Sentinel (percent of the stage), and where he looks for it. */
const VIEWS = [
  {
    src: jira,
    label: 'Jira',
    x: 13,
    y: 18,
    look: { x: -3, y: -2 },
    alt: 'The Jira ticket TEST-412 in Visor, with its linked pull request and chat',
  },
  {
    src: pullRequest,
    label: 'Pull request',
    x: 87,
    y: 18,
    look: { x: 3, y: -2 },
    alt: 'The pull request test-chambers#124, its checks and its linked ticket',
  },
  {
    src: iphone,
    label: 'iPhone simulator',
    x: 13,
    y: 82,
    look: { x: -3, y: 2 },
    alt: 'An iPhone simulator beside the conversation, showing the chamber board',
  },
  {
    src: sideChat,
    label: 'Side chat',
    x: 87,
    y: 82,
    look: { x: 3, y: 2 },
    alt: 'The code editor with a side chat answering a question about a line',
  },
  {
    src: conversation,
    label: 'Conversation',
    x: 50,
    y: 88,
    look: { x: 0, y: 3 },
    alt: 'The ticket’s conversation, where Visor reports the review and the next step',
  },
];
const CENTRE = { x: 50, y: 38 };
const GLANCE = 1.1;

/** The thesis as a constellation: the Sentinel in the middle, every view of the work wired to him. */
export const Thesis = () => {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, 0.25);
  const active = useActive(ref);
  // The title types once; his glance goes round the views on its own loop.
  const typing = useClock(active, 600, 600);
  const t = useClock(active, VIEWS.length * GLANCE, 2);
  const glance = VIEWS[Math.floor(t / GLANCE) % VIEWS.length];

  return (
    <section
      ref={ref}
      id="thesis"
      className={`band thesis${seen ? ' in' : ''}`}
      aria-labelledby="thesis-title"
    >
      <h2 id="thesis-title" className="display thesis-title">
        <TypedLine text="One conversation drives everything" elapsed={typing - 0.3} />
      </h2>
      <p className="lede">
        The ticket, the code, the review and the pull request all hang off one chat per item.
      </p>
      <div className="constellation">
        <svg className="wires" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {VIEWS.map((view) => (
            <line
              key={view.label}
              x1={CENTRE.x}
              y1={CENTRE.y}
              x2={view.x}
              y2={view.y}
              pathLength={1}
            />
          ))}
        </svg>
        <div className="constellation-bot">
          <SentinelMark className="sentinel" size={192} look={glance?.look ?? { x: 0, y: 0 }} />
        </div>
        {VIEWS.map((view, index) => (
          <figure
            key={view.label}
            className={`view${glance === view ? ' view-lit' : ''}`}
            style={{ left: `${view.x}%`, top: `${view.y}%`, transitionDelay: `${index * 110}ms` }}
          >
            <img src={view.src.src} alt={view.alt} loading="lazy" width={1600} height={1000} />
            <figcaption className="view-label">{view.label}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
};
