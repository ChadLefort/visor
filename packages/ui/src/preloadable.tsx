import { use } from 'react';
import type { ComponentType } from 'react';

type Preloadable<Props> = ComponentType<Props> & { preload: () => Promise<ComponentType<Props>> };

/** Like React.lazy, but skips suspending on first render if already preloaded. */
export const preloadable = <Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): Preloadable<Props> => {
  let loading: Promise<ComponentType<Props>> | undefined;

  const preload = () => {
    if (loading) return loading;

    const tracked = load().then(
      (component) => {
        // React reads a promise's `status` and `value`, so this one renders without suspending.
        void Object.assign(tracked, { status: 'fulfilled', value: component });

        return component;
      },
      (error: unknown) => {
        loading = undefined;

        throw error;
      },
    );

    loading = tracked;

    return tracked;
  };

  const Component = (props: Props) => {
    const Loaded = use(preload());

    return <Loaded {...props} />;
  };

  return Object.assign(Component, { preload });
};
