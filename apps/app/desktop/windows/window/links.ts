import type { DesktopInstance } from '~/desktop/interactions';
import { linkTarget } from '~/desktop/navigation';

type LinksOptions = {
  home: string;
  instances: readonly DesktopInstance[];
  readInstances: () => Promise<readonly DesktopInstance[]>;
  changed: (instances: readonly DesktopInstance[]) => void;
  load: (url: string) => void;
  openExternal: (url: string) => void;
};

// oxlint-disable-next-line visor/comments -- instances are linked in the distro's Visor, which has no way to tell this app, so a link is looked up again before it leaves the window
export const createLinks = ({
  home,
  readInstances,
  changed,
  load,
  openExternal,
  ...page
}: LinksOptions) => {
  let { instances } = page;

  return {
    instances: () => instances,
    open: async (url: unknown) => {
      const target = linkTarget(url, home, instances);

      if (!target) return;

      if (target.opens === 'here') {
        load(target.url);

        return;
      }

      const listed = await readInstances();

      if (linkTarget(url, home, listed)?.opens !== 'here') {
        openExternal(target.url);

        return;
      }

      instances = listed;
      changed(listed);
      load(target.url);
    },
  };
};
