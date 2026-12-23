import './watch.css';

import { useRef } from 'react';

import { INTRO, TOUR } from '../links';
import { useInView } from '../motion/useInView';
import { Picture } from '../pictures/Picture';
import { Section } from '../section/Section';
import { useSiteTheme } from '../theme/useSiteTheme';
import { thumbnail } from './thumbnails';

const VIDEOS = [
  { video: 'tour', href: TOUR, words: 'the tour, on youtube' },
  { video: 'intro', href: INTRO, words: 'why i built it, on youtube' },
] as const;

export const Watch = () => {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, 0.2);
  const theme = useSiteTheme();

  return (
    <Section ref={ref} id="tour" name="watch" field="dusk">
      <div className="videos">
        {VIDEOS.map(({ video, href, words }) => (
          <div key={video} className="video">
            <Picture file={thumbnail(video, theme)} alt="" seen={seen} />
            <a href={href}>{words} ↗</a>
          </div>
        ))}
      </div>
    </Section>
  );
};
