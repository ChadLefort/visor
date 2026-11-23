import { useParams, useSearch } from '@tanstack/react-router';
import { Empty } from '@visor/ui/ui';
import { type FC, type RefObject, use, useEffect, useRef } from 'react';
import { Form } from 'react-aria-components';

import { SettingsDraftContext } from './draft-context';
import { focusSetting } from './focus-setting';
import { SECTION_PAGES } from './section-pages';
import { SectionFrame } from './SectionFrame';
import { useVisibleSections } from './useVisibleSections';

const useFocusSetting = (
  root: RefObject<HTMLElement | null>,
  setting: string | undefined,
  section: string | undefined,
) => {
  useEffect(() => {
    const page = root.current;

    if (!page || !setting || !section || focusSetting(page, setting)) return;

    const observer = new MutationObserver(() => {
      if (focusSetting(page, setting)) observer.disconnect();
    });

    observer.observe(page, { childList: true, subtree: true, attributes: true });

    return () => {
      observer.disconnect();
    };
  }, [root, setting, section]);
};

export const SectionPage: FC = () => {
  const id = useParams({ strict: false, select: (params) => params.section });
  const setting = useSearch({ strict: false, select: (search) => search.setting });
  const draft = use(SettingsDraftContext);
  const { sections, pending } = useVisibleSections();
  const section = sections.find((item) => item.id === id);
  const root = useRef<HTMLElement>(null);

  useFocusSetting(root, setting, draft ? section?.id : undefined);

  if (!draft) return null;

  // A section that waits on a read isn't missing until the read says so.
  if (!section && pending) return null;

  if (!section)
    return <Empty title="Not available here">This section is only in the Mac app.</Empty>;

  const Settings = SECTION_PAGES[section.id];

  return (
    <SectionFrame ref={root} section={section}>
      {section.ownForms ? (
        <Settings {...draft.props} />
      ) : (
        <Form className="settings-form" onSubmit={draft.submit}>
          <Settings {...draft.props} />
        </Form>
      )}
    </SectionFrame>
  );
};
