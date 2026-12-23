import { useOpenLink } from '@visor/cli-shared/navigation/useOpenLink';
import { Picker } from '@visor/cli-shared/popup/Picker';

import type { MessageLink } from './message-links';

export const LinkPicker = ({ links }: { links: readonly MessageLink[] }) => {
  const openLink = useOpenLink();

  return (
    <Picker
      title="Links"
      about="Enter opens one"
      wide
      items={links.map(({ url, label }) => ({
        id: url,
        label,
        detail: label === url ? undefined : new URL(url).host,
        also: url,
        run: () => openLink(url),
      }))}
      empty="No links in this conversation yet."
    />
  );
};
