import { useRef } from 'react';

import panes from '../media/panes.webp';
import { useInView } from '../motion/useInView';
import { Picture } from '../pictures/Picture';
import { Section } from '../section/Section';

const SHOTS = [
  { id: 'panes', alt: 'A chat, a browser and a terminal side by side in Visor', file: panes },
];

export const Panes = () => {
  const ref = useRef<HTMLElement>(null);

  return (
    <Section
      ref={ref}
      id="panes"
      field="glow"
      name="panes"
      words="open anything beside anything. chats, files, terminals and the browser split the window, or take a tab of their own."
    >
      <Picture shots={SHOTS} shown="panes" seen={useInView(ref, 0.2)} />
    </Section>
  );
};
