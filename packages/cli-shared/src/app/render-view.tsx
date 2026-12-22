import type { View, ViewName, ViewOf } from '@visor/cli-shared/app/view';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { AppViewContext, ViewTable } from './definition';
import { SectionEntries } from './Rail';
import { sectionEntries } from './sections';

const renderWith = <Name extends ViewName>(
  views: ViewTable,
  view: ViewOf<Name>,
  context: AppViewContext,
) => views[view.name]?.render(view, context);

const UnknownView = () => {
  const hex = useHex();

  return <text fg={hex.error}>Unknown view</text>;
};

export const renderView = (views: ViewTable, view: View, context: AppViewContext) => {
  if (view.name === 'section-menu') {
    // oxlint-disable-next-line visor/comments -- React reuses a same-type component's state without a key
    // Every section renders this same component, so without a key React would carry one
    // section's focused entry into the next.
    return (
      <SectionEntries
        key={view.section}
        entries={sectionEntries(views, view.section)}
        onNavigate={context.push}
        onBack={context.back}
        initialRestore={context.restoredSelection}
      />
    );
  }

  return renderWith(views, view, context) ?? <UnknownView />;
};
