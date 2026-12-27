import type { DesktopInstance } from '~/desktop/interactions';
import { joinedPage, linkTarget } from '~/desktop/navigation';

export const originOf = (url: unknown) =>
  typeof url === 'string' ? URL.parse(url)?.origin : undefined;

type LinksOptions = {
  home: string;
  instances: readonly DesktopInstance[];
  readInstances: () => Promise<readonly DesktopInstance[]>;
  changed: (instances: readonly DesktopInstance[]) => void;
  load: (url: string) => void;
  openExternal: (url: string) => void;
};

export const createLinks = ({
  home,
  readInstances,
  changed,
  load,
  openExternal,
  ...page
}: LinksOptions) => {
  let { instances } = page;
  let reading = Promise.resolve();

  const read = async () => {
    const listed = await readInstances();

    if (Bun.deepEquals(listed, instances)) return;

    instances = listed;
    changed(listed);
  };

  const refresh = () => (reading = reading.then(read, read));

  return {
    instances: () => instances,
    joined: (url: unknown) => joinedPage(url, page.instances, instances),
    refresh,
    open: async (url: unknown) => {
      const target = linkTarget(url, home, instances);

      if (!target) return;

      if (target.opens === 'here') {
        load(target.url);

        return;
      }

      await refresh();

      if (linkTarget(url, home, instances)?.opens === 'here') load(target.url);
      else openExternal(target.url);
    },
  };
};
