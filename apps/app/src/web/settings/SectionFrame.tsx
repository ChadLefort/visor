import { Link } from '@tanstack/react-router';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ArrowLeft } from 'lucide-react';
import type { FC, ReactNode, Ref } from 'react';

import type { Section } from './sections';

type SectionFrameProps = { section: Section; ref?: Ref<HTMLElement>; children: ReactNode };

/** A section's page: its title with the way back, over its body, loaded or in bones. */
export const SectionFrame: FC<SectionFrameProps> = ({ section, ref, children }) => (
  <article
    ref={ref}
    className="settings-section-page"
    data-section={section.id}
    aria-labelledby="settings-page-title"
  >
    <header
      className="settings-page-header"
      data-named-by-card={section.heading ? undefined : true}
      {...{ [VIM.pane]: true, [VIM.controls]: true }}
    >
      <Link to="/settings" className="settings-page-back" aria-label="Back to Settings">
        <ArrowLeft size={20} aria-hidden="true" />
      </Link>
      <h1 id="settings-page-title">{section.title}</h1>
    </header>
    <div className="settings-page-body" {...{ [VIM.pane]: true }}>
      {children}
    </div>
  </article>
);
