import { Picker } from '../palette/Picker';
import type { MessageLink } from './message-links';
import { useBrowse } from './useBrowse';

export const LinkPicker = ({ links }: { links: readonly MessageLink[] }) => {
  const browse = useBrowse();

  return (
    <Picker
      title="Links"
      about="Enter opens one in the browser"
      wide
      items={links.map(({ url, label }) => ({
        id: url,
        label,
        detail: label === url ? undefined : new URL(url).host,
        also: url,
        run: () => browse(url),
      }))}
      empty="No links in this conversation yet."
    />
  );
};
