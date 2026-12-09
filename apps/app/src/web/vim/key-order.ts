type Turn = 'leader' | 'navigation';

type Handler = (event: KeyboardEvent) => void;

// oxlint-disable-next-line visor/comments -- why leader must run before navigation
// The leader hears each key first and preventDefaults what it claims, so Space g isn't read as g g
// and the l in Space w l isn't a motion.
const handlers: Record<Turn, Set<Handler>> = { leader: new Set(), navigation: new Set() };

const onKeyDown = (event: KeyboardEvent) => {
  for (const handler of handlers.leader) handler(event);

  for (const handler of handlers.navigation) handler(event);
};

const idle = () => handlers.leader.size + handlers.navigation.size === 0;

export const listenForKeys = (turn: Turn, handler: Handler) => {
  if (idle()) window.addEventListener('keydown', onKeyDown, true);

  handlers[turn].add(handler);

  return () => {
    handlers[turn].delete(handler);

    if (idle()) window.removeEventListener('keydown', onKeyDown, true);
  };
};
