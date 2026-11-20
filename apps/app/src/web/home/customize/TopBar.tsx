import { Link } from '@tanstack/react-router';
import { Button } from '@visor/ui/controls';
import { ChevronLeft } from 'lucide-react';
import type { FC } from 'react';

import { SaveState } from '@/web/settings/frame/SaveState';
import { changesTo, SETTING_CHANGES } from '@/web/settings/setting-changes';

// Settings' other switches save through the same changes, so the bar counts only Home's.
const homeCardsChange = changesTo('homeCards');

/** Back to Home, what was saved, Reset while Home isn't its default, and Done. */
export const TopBar: FC<{ onReset?: () => void }> = ({ onReset }) => (
  <header className="se-bar">
    <Link to="/chat" className="button button-quiet se-back">
      <ChevronLeft size={18} aria-hidden="true" />
      Home
    </Link>
    {/* A phone has no room for it beside the buttons, and the page says where it is. */}
    <h1 className="hb-title">Customize Home</h1>
    <span className="sb-spacer" />
    <SaveState saved="Saved. Home shows it now." changes={SETTING_CHANGES} only={homeCardsChange} />
    <Button className="button button-quiet" isDisabled={!onReset} onPress={onReset}>
      Reset
    </Button>
    <Link to="/chat" className="button">
      Done
    </Link>
  </header>
);
