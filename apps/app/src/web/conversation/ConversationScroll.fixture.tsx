import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { Button } from '@visor/ui/controls';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { useConversationScroll } from './useConversationScroll';

// The latest page holds a fixed number of entries, so each new one lets the oldest message go.
const MESSAGES = 30;

const Fixture = () => {
  const [height, setHeight] = useState(
    Number(new URLSearchParams(location.search).get('stream') ?? 2000),
  );

  const [first, setFirst] = useState(0);
  const [commands, setCommands] = useState(3);
  const [replies, setReplies] = useState(0);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [settling, setSettling] = useState(false);

  const log = useRef<HTMLPreElement>(null);

  const {
    viewport,
    atBottom,
    onScroll,
    onWheel,
    onTouchStart,
    onTouchMove,
    onKeyDown,
    jumpToLatest,
  } = useConversationScroll();

  // A tool's output scrolls on its own, and shows its latest lines.
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, []);

  return (
    <main>
      <Button id="grow" onPress={() => setHeight((value) => value + 800)}>
        Stream output
      </Button>
      <Button id="shrink" onPress={() => setHeight((value) => value - 600)}>
        Fold working group
      </Button>
      <Button
        id="command"
        onPress={() => {
          setFirst((value) => value + 1);
          setCommands((value) => value + 1);
        }}
      >
        Run command
      </Button>
      <Button
        id="reply"
        onPress={() => {
          setFirst((value) => value + 1);
          setReplies((value) => value + 1);
        }}
      >
        Start reply
      </Button>
      <Button id="image" onPress={() => setImageLoaded(true)}>
        Load image
      </Button>
      <Button
        id="settle"
        onPress={() => {
          // The streamed messages go and the kept ones take their place at the same height, laid
          // out in between, which clamps the view up with nothing left resized.
          flushSync(() => setSettling(true));
          void viewport.current?.scrollHeight;
          setSettling(false);
        }}
      >
        Settle reply
      </Button>
      {!atBottom && (
        <Button id="latest" onPress={jumpToLatest}>
          Jump to latest
        </Button>
      )}
      <output>{atBottom ? 'Following' : 'Reading earlier'}</output>
      <div
        id="viewport"
        role="region"
        tabIndex={0}
        aria-label="Conversation messages"
        ref={viewport}
        onScroll={onScroll}
        onWheel={onWheel}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onKeyDown={onKeyDown}
        style={{ height: 400, overflow: 'auto' }}
      >
        <div>
          {Array.from({ length: settling ? 0 : MESSAGES - first }, (_, index) => first + index).map(
            (id) => (
              <article
                key={id}
                style={{ height: id === first && imageLoaded ? 360 : 60, margin: 0 }}
              >
                Message {id}
                {id === 12 && <a href="#earlier">Earlier link</a>}
              </article>
            ),
          )}
          <pre ref={log} id="log" style={{ height: 60, overflow: 'auto', margin: 0 }}>
            {Array.from({ length: 12 }, (_, index) => `Output line ${index + 1}`).join('\n')}
          </pre>
          <pre id="code" style={{ overflowX: 'auto', margin: 0 }}>
            {`const wide = '${'wide '.repeat(120)}';`}
          </pre>
          <details id="earlier" open>
            <summary style={{ height: 24 }}>Earlier output</summary>
            <div style={{ height: 60 }}>Earlier lines</div>
          </details>
          <section id="batch">
            <p style={{ height: 24, margin: 0 }}>Ran {commands} commands</p>
            {Array.from({ length: commands }, (_, index) => (
              <div key={index} style={{ height: 60 }}>
                Command {index + 1}
              </div>
            ))}
          </section>
          {Array.from({ length: replies }, (_, index) => (
            <article key={index} style={{ height: 120, margin: 0 }}>
              Visor reply {index + 1}
            </article>
          ))}
          {height > 0 && <div style={{ height }}>Messages and tool activity</div>}
        </div>
      </div>
    </main>
  );
};

// The transcript pins again after each navigation, so it needs a router.
const router = createRouter({
  routeTree: createRootRoute({ component: Fixture }),
  history: createMemoryHistory(),
});

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <RouterProvider router={router} />
  </PreferencesProvider>,
);
