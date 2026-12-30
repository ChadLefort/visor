import { use } from 'react';
import type { ComponentType } from 'react';

type Preloadable<Props> = ComponentType<Props> & { preload: () => Promise<ComponentType<Props>> };

export const preloadable = <Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): Preloadable<Props> => {
  let loading: Promise<ComponentType<Props>> | undefined;
  let shown = false;

  const preload = () => {
    if (loading) return loading;

    const tracked = load().then(
      (component) => {
        // React reads a promise's `status` and `value`, so this one renders without suspending.
        void Object.assign(tracked, { status: 'fulfilled', value: component });

        return component;
      },
      (error: unknown) => {
        // oxlint-disable-next-line visor/comments -- React renders again when a promise it waits on rejects
        // A new import on that render would fail and render again, so a shown one keeps its failure.
        if (!shown) loading = undefined;

        throw error;
      },
    );

    loading = tracked;

    return tracked;
  };

  const show = () => {
    shown = true;

    return preload();
  };

  const Component = (props: Props) => {
    const Loaded = use(show());

    return <Loaded {...props} />;
  };

  return Object.assign(Component, { preload });
};
