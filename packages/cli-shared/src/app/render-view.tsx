import type { View, ViewName, ViewOf } from '@visor/cli-shared/app/view';
import { PageStoreProvider } from '@visor/cli-shared/page/store';
import type { PageStore } from '@visor/cli-shared/page/store';
import { useHex } from '@visor/cli-shared/theme/colors';

import { OpenViewProvider } from '../chat/backend/useOpenLink';
import type { AppViewContext, ViewTable } from './definition';
import { SectionPage } from './entries';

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
    return <SectionPage section={view.section} onBack={context.back} />;
  }

  return renderWith(views, view, context) ?? <UnknownView />;
};

type ShownViewProps = { views: ViewTable; view: View; context: AppViewContext; page: PageStore };

export const ShownView = ({ views, view, context, page }: ShownViewProps) => (
  <PageStoreProvider value={page}>
    <OpenViewProvider value={context.push}>{renderView(views, view, context)}</OpenViewProvider>
  </PageStoreProvider>
);
