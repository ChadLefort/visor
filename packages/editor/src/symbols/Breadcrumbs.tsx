import { Button } from '@visor/ui/controls';
import { ChevronRight } from 'lucide-react';
import { type FC, Fragment, use } from 'react';

import { useViewPreference } from '../file-editor/view-preferences';
import { readOutline, useOutlineTrail } from './outline-feed';
import { PathRevealContext } from './path-reveal';
import { SymbolIcon } from './SymbolIcon';
import './assets/symbols.css';

const Separator: FC = () => (
  <ChevronRight className="breadcrumb-separator" size={13} aria-hidden="true" />
);

// Each part shows in the file tree, where there is one.
const PathParts: FC<{ path: string }> = ({ path }) => {
  const reveal = use(PathRevealContext);
  const parts = path.split('/');

  return parts.map((part, index) => {
    const whole = parts.slice(0, index + 1).join('/');

    return (
      <Fragment key={whole}>
        {index > 0 && <Separator />}
        {reveal ? (
          <Button
            className="breadcrumb breadcrumb-path"
            onPress={() => reveal(whole)}
            aria-label={`Show ${whole} in the file tree`}
          >
            {part}
          </Button>
        ) : (
          <span className="breadcrumb breadcrumb-path">{part}</span>
        )}
      </Fragment>
    );
  });
};

const SymbolParts: FC = () =>
  useOutlineTrail().map((symbol) => (
    <Fragment key={symbol.id}>
      <Separator />
      <Button className="breadcrumb" onPress={() => readOutline().file?.go(symbol)}>
        <SymbolIcon kind={symbol.kind} />
        <span className="breadcrumb-name">{symbol.name}</span>
      </Button>
    </Fragment>
  ));

/**
 * The path and the symbols the cursor is inside, above the code. It only draws again when the cursor
 * crosses into another symbol, which the store works out without asking anyone.
 */
export const Breadcrumbs: FC<{ path: string }> = ({ path }) =>
  useViewPreference('breadcrumbs') ? (
    <nav className="symbol-breadcrumbs" aria-label="Where the cursor is">
      <PathParts path={path} />
      <SymbolParts />
    </nav>
  ) : null;
