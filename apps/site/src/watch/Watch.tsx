import { Play } from 'lucide-react';

import { Section } from '../section/Section';

interface Video {
  href: string;
  label: string;
  thumbnail: { src: string; width: number; height: number };
}

export const Watch = ({ videos }: { videos: Video[] }) => (
  <Section id="tour" name="watch" field="dusk">
    <div className="tour">
      {videos.map(({ href, label, thumbnail }) => (
        <a key={href} className="tour-link" href={href} aria-label={label}>
          <img {...thumbnail} alt="" loading="lazy" />
          <span className="tour-play" aria-hidden="true">
            <Play size={14} fill="currentColor" />
            Watch on YouTube
          </span>
        </a>
      ))}
    </div>
  </Section>
);
